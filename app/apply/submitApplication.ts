'use server';

import { randomUUID } from 'crypto';
import { headers } from 'next/headers';
import { createClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/utils/supabase/admin';
import { dispatchNotifications } from '@/lib/notifications/dispatch';
import { cardLinkEmail, newApplicationEmail } from '@/lib/email/templates';
import { sendEmail } from '@/lib/email/client';
import { isBillingEnabled } from '@/lib/stripe/client';
import { cardLinkPath, cardLinkUrl, membershipPriceLabel } from '@/lib/stripe/applicationCard';
import { firstLengthError } from '@/utils/validation';
import { verifyCaptcha } from '@/lib/captcha';
import { checkRateLimit } from '@/lib/rateLimit';
import { clientIp } from '@/utils/requestIp';
import { getOpenSeats } from './openSeats';

export interface ApplicationFormData {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  clubId: string;
  companyName: string;
  title: string;
  bio: string;
  coreSkills: string;
  // Open industry seat the applicant picked (see getOpenSeats). Required when
  // the club has an open seat; empty when it has none.
  seatId?: string;
}

export interface SubmitApplicationOptions {
  // True when the form was sent from inside the iOS / Android app. The app
  // never asks for a card (App Store 3.1.1), so the card link goes by email.
  native?: boolean;
}

export interface SubmitApplicationResult {
  success: boolean;
  message?: string;
  // Web only: where to send the applicant to save their card (Stripe setup
  // mode, no charge). Absent when billing is off or nothing new was saved.
  cardUrl?: string;
}

export async function submitApplicationAction(
    formData: ApplicationFormData,
    captchaToken?: string,
    options: SubmitApplicationOptions = {},
): Promise<SubmitApplicationResult> {
    if (!formData || !formData.firstName || !formData.lastName || !formData.email || !formData.phone || !formData.clubId || !formData.companyName || !formData.title || !formData.bio || !formData.coreSkills) {
        return { success: false, message: 'Invalid submission: Missing required fields.' };
    }

    // Abuse protection for this public, unauthenticated endpoint (human check +
    // per-IP / per-email throttling). All no-op gracefully when unconfigured.
    const ip = clientIp(await headers());
    if (!(await verifyCaptcha(captchaToken, ip))) {
        return { success: false, message: 'Please complete the verification challenge and try again.' };
    }
    const tooBusy = { success: false, message: 'Too many submissions. Please wait a little and try again.' };
    if (!(await checkRateLimit(`apply:ip:${ip}`, 5, '10 m')).ok) return tooBusy;
    if (!(await checkRateLimit(`apply:email:${formData.email.trim().toLowerCase()}`, 3, '1 h')).ok) return tooBusy;

    const lengthError = firstLengthError([
        ['First name', formData.firstName, 'name'],
        ['Last name', formData.lastName, 'name'],
        ['Email', formData.email, 'email'],
        ['Phone', formData.phone, 'phone'],
        ['Company name', formData.companyName, 'shortText'],
        ['Title', formData.title, 'shortText'],
        ['Bio', formData.bio, 'longText'],
        ['Core skills', formData.coreSkills, 'skills'],
    ]);
    if (lengthError) {
        return { success: false, message: lengthError };
    }

    // The club must be a live, real club: not archived and not the App Store
    // review club. The form only lists those, but this endpoint is public.
    // ('*' so this still works before the is_demo column exists.)
    const { data: club } = await createAdminClient()
        .from('clubs')
        .select('*')
        .eq('id', formData.clubId)
        .is('archived_at', null)
        .maybeSingle();
    if (!club || club.is_demo) {
        return { success: false, message: 'Please pick one of the clubs in the list.' };
    }

    // The seat must be an open seat of the chosen club. The form only lists
    // those, but this endpoint is public, so check again here.
    const seatId = (formData.seatId || '').trim() || null;
    if (seatId) {
        const { data: seat } = await createAdminClient()
            .from('club_seats')
            .select('id, club_id, status, member_id')
            .eq('id', seatId)
            .maybeSingle();
        if (!seat || seat.club_id !== formData.clubId || seat.status !== 'open' || seat.member_id) {
            return { success: false, message: 'That seat was just taken. Please pick another seat.' };
        }
    } else {
        let openSeats;
        try {
            openSeats = await getOpenSeats(formData.clubId);
        } catch {
            return { success: false, message: 'We could not load the open seats. Please try again.' };
        }
        if (openSeats.length > 0) {
            return { success: false, message: 'Please pick the seat you are applying for.' };
        }
    }

    const supabase = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    );

    // Set the id here (anon can insert but not read rows back) so the card
    // link below can point at this application.
    const applicationId = randomUUID();
    const row = {
        id: applicationId,
        first_name: formData.firstName,
        last_name: formData.lastName,
        email: formData.email,
        phone: formData.phone,
        club_id: formData.clubId,
        company_name: formData.companyName,
        title: formData.title,
        bio: formData.bio,
        core_skills: formData.coreSkills,
    };

    let { error } = await supabase
        .from('pending_applications')
        .insert([seatId ? { ...row, seat_id: seatId } : row]);

    // If this code deploys before the seat_id migration has run, don't lose the
    // application: save it without the seat (a director seats them by hand).
    if (error && seatId && (error.code === 'PGRST204' || error.code === '42703')) {
        console.error('[submitApplication] seat_id column missing, saving without seat:', error);
        ({ error } = await supabase.from('pending_applications').insert([row]));
    }

    if (error) {
        // Duplicate email (unique violation). Return the SAME success response as
        // a fresh submission so the form can't be used to enumerate which emails
        // already have an application / membership on file. Skip the director
        // notification below since nothing new was created.
        if (error.code === '23505') {
            return { success: true };
        }
        console.error('Error inserting application:', error);
        return { success: false, message: 'Failed to submit application.' };
    }

    // Best-effort: alert the club's directors (and platform admins) that a new
    // application is waiting. Never let a notification failure fail the
    // submission — the applicant has already done their part.
    try {
        await notifyDirectorsOfApplication(formData);
    } catch (notifyError) {
        console.error('[submitApplication] director notification failed:', notifyError);
    }

    // Card on file: nothing is charged until a director approves. On the web
    // the form goes straight to Stripe; in the phone app the link is emailed.
    if (!isBillingEnabled()) return { success: true };
    if (options.native) {
        try {
            await emailCardLink(applicationId, formData);
        } catch (emailError) {
            console.error('[submitApplication] card link email failed:', emailError);
        }
        return { success: true };
    }
    return { success: true, cardUrl: cardLinkPath(applicationId) ?? undefined };
}

async function emailCardLink(applicationId: string, formData: ApplicationFormData): Promise<void> {
    const url = cardLinkUrl(applicationId);
    if (!url) return;
    const [{ data: club }, priceLabel] = await Promise.all([
        createAdminClient().from('clubs').select('name, display_name').eq('id', formData.clubId).maybeSingle(),
        membershipPriceLabel(),
    ]);
    await sendEmail({
        to: formData.email,
        ...cardLinkEmail({
            firstName: formData.firstName,
            clubName: club?.display_name || club?.name || undefined,
            priceLabel: priceLabel ?? undefined,
            url,
        }),
    });
}

async function notifyDirectorsOfApplication(formData: ApplicationFormData): Promise<void> {
    const admin = createAdminClient();

    // Directors of the requested club, plus any platform admins, so the
    // application is never stranded if a club has no director assigned.
    const [{ data: directors }, { data: admins }, { data: club }] = await Promise.all([
        admin.from('members').select('id').eq('current_club_id', formData.clubId).eq('club_director', true),
        admin.from('members').select('id').eq('is_admin', true),
        admin.from('clubs').select('name').eq('id', formData.clubId).maybeSingle(),
    ]);

    const recipientIds = Array.from(
        new Set([...(directors ?? []), ...(admins ?? [])].map((r) => r.id as string)),
    );
    if (recipientIds.length === 0) return;

    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';
    const applicantName = `${formData.firstName} ${formData.lastName}`.trim();

    await dispatchNotifications({
        category: 'application',
        recipientMemberIds: recipientIds,
        push: {
            title: 'New membership application',
            body: `${applicantName} applied to join${club?.name ? ` ${club.name}` : ''}.`,
            url: `${siteUrl}/dashboard/applications`,
            tag: 'application-submitted',
        },
        email: newApplicationEmail({
            applicantName,
            clubName: club?.name ?? undefined,
            url: `${siteUrl}/dashboard/applications`,
        }),
    });
}