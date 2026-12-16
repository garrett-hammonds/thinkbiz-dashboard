'use client';

import { useState, useEffect, useCallback, useRef, useSyncExternalStore } from 'react';
import { submitApplicationAction } from './submitApplication';
import { getOpenSeats, type OpenSeatOption } from './openSeats';
import { getApplyBillingInfo, type ApplyBillingInfo } from './billingInfo';
import { isNative } from '@/lib/native/bridge';
import { useIsNative } from '@/lib/native/useIsNative';
import { createClient } from '../../utils/supabase/client';
import { Turnstile } from '@/components/Turnstile';
import { clubOptionLabel, sortClubOptions, type ClubPickerOption } from '@/utils/clubLabel';

const CAPTCHA_ENABLED = !!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

// Where Stripe and the card links send applicants back to: /apply?card=<state>.
type CardState = 'saved' | 'processing' | 'skipped' | 'closed' | 'invalid' | 'error';
const CARD_STATES: CardState[] = ['saved', 'processing', 'skipped', 'closed', 'invalid', 'error'];
const subscribeNoop = () => () => {};

function readCardReturn(search: string): { state: CardState | null; retryUrl: string | null } {
    const params = new URLSearchParams(search);
    const card = params.get('card') as CardState | null;
    if (!card || !CARD_STATES.includes(card)) return { state: null, retryUrl: null };
    const next = params.get('next');
    return { state: card, retryUrl: next && next.startsWith('/apply/card?') ? next : null };
}

export default function ApplyPage() {
    const [formData, setFormData] = useState({
        firstName: '',
        lastName: '',
        email: '',
        phone: '',
        clubId: '',
        companyName: '',
        title: '',
        bio: '',
        coreSkills: '',
        seatId: ''
    });
    const [step, setStep] = useState(1);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [clubs, setClubs] = useState<ClubPickerOption[]>([]);
    const [isLoadingClubs, setIsLoadingClubs] = useState(true);
    const [captchaToken, setCaptchaToken] = useState<string | null>(null);
    const onVerify = useCallback((token: string | null) => setCaptchaToken(token), []);
    const [seats, setSeats] = useState<OpenSeatOption[]>([]);
    const [isLoadingSeats, setIsLoadingSeats] = useState(false);
    const [seatsError, setSeatsError] = useState(false);
    const [billing, setBilling] = useState<ApplyBillingInfo | null>(null);
    // Coming back from Stripe or a card link: /apply?card=<state>.
    const search = useSyncExternalStore(subscribeNoop, () => window.location.search, () => '');
    const { state: cardState, retryUrl: cardRetryUrl } = readCardReturn(search);
    const [isRedirecting, setIsRedirecting] = useState(false);
    // Inside the phone app the form never asks for a card (App Store 3.1.1).
    const native = useIsNative();

    // Load a club's open seats. Only open seats are offered, so an applicant
    // can only ask for a seat nobody holds. The latest club wins if the
    // applicant switches clubs while a load is in flight.
    const seatRequest = useRef(0);
    const loadSeats = useCallback(async (clubId: string, preferredSeatId = '') => {
        const request = ++seatRequest.current;
        if (!clubId) {
            setSeats([]);
            setSeatsError(false);
            setIsLoadingSeats(false);
            return;
        }
        setIsLoadingSeats(true);
        let list: OpenSeatOption[] = [];
        let failed = false;
        try {
            list = await getOpenSeats(clubId);
        } catch {
            failed = true;
        }
        if (request !== seatRequest.current) return;
        setSeatsError(failed);
        setSeats(list);
        // Keep a pre-picked seat only if it is open in this club.
        setFormData(prev => ({ ...prev, seatId: list.some((s) => s.id === preferredSeatId) ? preferredSeatId : '' }));
        setIsLoadingSeats(false);
    }, []);

    useEffect(() => {
        getApplyBillingInfo().then(setBilling).catch(() => setBilling(null));
    }, []);

    useEffect(() => {
        const fetchClubs = async () => {
            const supabase = createClient();
            // '*' rather than the picker fields plus is_demo, so the picker
            // keeps working if this deploys before the is_demo migration runs.
            const { data: rows, error } = await supabase.from('clubs').select('*').is('archived_at', null);
            // The App Store review club is not a real club: leave it out.
            const data = rows ? (rows as (ClubPickerOption & { is_demo?: boolean | null })[]).filter((c) => !c.is_demo) : null;
            if (data) {
                setClubs(sortClubOptions(data));
            } else if (error) {
                console.error('Error fetching clubs:', error);
            }
            setIsLoadingClubs(false);

            // Links can pre-pick a club and seat: /apply?club=<id>&seat=<id>.
            const params = new URLSearchParams(window.location.search);
            const club = params.get('club');
            if (club && data?.some((c) => c.id === club)) {
                setFormData(prev => ({ ...prev, clubId: club }));
                await loadSeats(club, params.get('seat') || '');
            }
        };
        fetchClubs();
    }, [loadSeats]);

    const selectedClub = clubs.find((c) => c.id === formData.clubId) ?? null;

    const handleNext = () => {
        const { firstName, lastName, email, phone, clubId, seatId } = formData;
        
        if (!firstName.trim() || !lastName.trim() || !email.trim() || !phone.trim() || !clubId) {
            alert('Please fill out all fields before proceeding.');
            return;
        }

        if (isLoadingSeats) {
            return;
        }
        if (seatsError) {
            alert('We could not load the open seats for this club. Please try again.');
            void loadSeats(clubId);
            return;
        }
        if (seats.length > 0 && !seatId) {
            alert('Please pick the seat you are applying for.');
            return;
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email.trim())) {
            alert('Please enter a valid email address.');
            return;
        }

        setStep(2);
    };

    const handleBack = () => {
        setStep(1);
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
        const { name, value } = e.target;
        // A new club has its own seats, so clear the seat pick.
        setFormData(prev => ({ ...prev, [name]: value, ...(name === 'clubId' ? { seatId: '' } : {}) }));
        if (name === 'clubId') {
            void loadSeats(value);
        }
    };

    const submitApplication = async (e: React.FormEvent) => {
        e.preventDefault();

        if (CAPTCHA_ENABLED && !captchaToken) {
            alert('Please complete the verification challenge below.');
            return;
        }

        setIsSubmitting(true);

        const result = await submitApplicationAction(formData, captchaToken ?? undefined, { native: isNative() });

        if (result.success && result.cardUrl && !isNative()) {
            // Last step on the web: save a card with Stripe (nothing is charged).
            setIsRedirecting(true);
            window.location.href = result.cardUrl;
            return;
        }

        setIsSubmitting(false);

        if (result.success) {
            setStep(3);
        } else {
            alert(result.message || 'An error occurred. Please try again.');
        }
    };

    return (
        <main className="flex page-shell flex-col items-center justify-center px-4 pb-6 sm:px-6 bg-gray-50">
            <div className="mt-6 w-full max-w-md bg-white rounded-xl border border-gray-100 shadow-card p-5 sm:p-8 transition-all duration-200">
                {cardState && <CardStatus state={cardState} retryUrl={cardRetryUrl} />}

                {!cardState && (step === 1 || step === 2) && (
                    <div className="text-xs font-bold uppercase mb-2 text-center text-gray-500">Step {step} of 2</div>
                )}
                <h1 className="text-3xl font-bold leading-snug text-foreground text-center mb-6">Apply for ThinkBiz</h1>
                
                {!cardState && step === 1 && (
                    <div className="space-y-5">
                        <div>
                            <label className="block text-sm font-semibold text-gray-900 mb-2">First Name</label>
                            <input type="text" name="firstName" value={formData.firstName} onChange={handleChange} className="w-full rounded-lg border border-gray-300 p-3 text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-colors" required />
                        </div>
                        <div>
                            <label className="block text-sm font-semibold text-gray-900 mb-2">Last Name</label>
                            <input type="text" name="lastName" value={formData.lastName} onChange={handleChange} className="w-full rounded-lg border border-gray-300 p-3 text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-colors" required />
                        </div>
                        <div>
                            <label className="block text-sm font-semibold text-gray-900 mb-2">Email</label>
                            <input type="email" name="email" value={formData.email} onChange={handleChange} className="w-full rounded-lg border border-gray-300 p-3 text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-colors" required />
                        </div>
                        <div>
                            <label className="block text-sm font-semibold text-gray-900 mb-2">Phone</label>
                            <input type="tel" name="phone" value={formData.phone} onChange={handleChange} className="w-full rounded-lg border border-gray-300 p-3 text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-colors" required />
                        </div>
                        <div>
                            <label className="block text-sm font-semibold text-gray-900 mb-2">Club Name</label>
                            <select name="clubId" value={formData.clubId} onChange={handleChange} className="w-full rounded-lg border border-gray-300 p-3 text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-colors" required disabled={isLoadingClubs}>
                                <option value="">{isLoadingClubs ? 'Loading clubs…' : 'Select a club'}</option>
                                {clubs.map((club) => (
                                    <option key={club.id} value={club.id}>{clubOptionLabel(club)}</option>
                                ))}
                            </select>
                            {selectedClub && <SelectedClub club={selectedClub} />}
                        </div>
                        {formData.clubId && seatsError && (
                            <p className="text-sm text-red-600">
                                We could not load the open seats for this club.{' '}
                                <button type="button" onClick={() => void loadSeats(formData.clubId)} className="font-semibold underline">Try again</button>
                            </p>
                        )}
                        {formData.clubId && (isLoadingSeats || seats.length > 0) && (
                            <div>
                                <label className="block text-sm font-semibold text-gray-900 mb-2">Seat <span className="text-gray-500 font-normal">(your industry)</span></label>
                                <select name="seatId" value={formData.seatId} onChange={handleChange} className="w-full rounded-lg border border-gray-300 p-3 text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-colors" required disabled={isLoadingSeats}>
                                    <option value="">{isLoadingSeats ? 'Loading open seats…' : 'Select your seat'}</option>
                                    {seats.map((seat) => (
                                        <option key={seat.id} value={seat.id}>{seat.industry}</option>
                                    ))}
                                </select>
                                <p className="mt-2 text-sm text-gray-500">Each club has one seat per industry. Only open seats are listed.</p>
                            </div>
                        )}
                        <button onClick={handleNext} disabled={isLoadingSeats} className="w-full bg-primary text-white hover:bg-secondary rounded-lg px-6 py-3 font-semibold transition-colors duration-200 focus-visible:outline-primary disabled:opacity-50 mt-4">Next step</button>
                    </div>
                )}

                {!cardState && step === 2 && (
                    <form onSubmit={submitApplication} className="space-y-5">
                        <div>
                            <label className="block text-sm font-semibold text-gray-900 mb-2">Company Name</label>
                            <input type="text" name="companyName" value={formData.companyName} onChange={handleChange} className="w-full rounded-lg border border-gray-300 p-3 text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-colors" required />
                        </div>
                        <div>
                            <label className="block text-sm font-semibold text-gray-900 mb-2">Title</label>
                            <input type="text" name="title" value={formData.title} onChange={handleChange} className="w-full rounded-lg border border-gray-300 p-3 text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-colors" required />
                        </div>
                        <div>
                            <label className="block text-sm font-semibold text-gray-900 mb-2">Bio</label>
                            <textarea name="bio" value={formData.bio} onChange={handleChange} className="w-full rounded-lg border border-gray-300 p-3 h-28 resize-none text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-colors" maxLength={300} required />
                        </div>
                        <div>
                            <label className="block text-sm font-semibold text-gray-900 mb-2">Core Skills <span className="text-gray-500 font-normal">(comma separated)</span></label>
                            <input type="text" name="coreSkills" value={formData.coreSkills} onChange={handleChange} className="w-full rounded-lg border border-gray-300 p-3 text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-colors" required />
                        </div>
                        <Turnstile onVerify={onVerify} />
                        {native === false && billing?.cardStep && (
                            <p className="rounded-lg bg-gray-50 border border-gray-100 px-3 py-2 text-sm text-gray-700">
                                Next, you will save a card with our payment provider, Stripe. You will not be charged
                                today. If your application is approved, your {billing.priceLabel ? `${billing.priceLabel} ` : ''}membership
                                starts that day. If it is not approved, your card is removed and never charged.
                            </p>
                        )}
                        <div className="flex flex-col-reverse gap-3 pt-4 sm:flex-row sm:gap-4">
                            <button type="button" onClick={handleBack} className="w-full text-primary hover:bg-primary/10 rounded-lg px-4 py-3 font-semibold transition-colors duration-200">Back</button>
                            <button type="submit" disabled={isSubmitting} className="w-full bg-primary text-white hover:bg-secondary rounded-lg px-6 py-3 font-semibold transition-colors duration-200 focus-visible:outline-primary disabled:opacity-50">
                                {isRedirecting
                                    ? 'Opening Stripe…'
                                    : isSubmitting
                                      ? 'Submitting…'
                                      : native === false && billing?.cardStep
                                        ? 'Submit and save card'
                                        : 'Submit application'}
                            </button>
                        </div>
                    </form>
                )}

                {!cardState && step === 3 && (
                    <div className="text-center py-6">
                        <h2 className="text-3xl font-bold leading-snug text-foreground mb-4">Application received</h2>
                        <div className="border-t-4 border-primary w-16 mx-auto mb-4"></div>
                        <p className="text-base leading-relaxed text-gray-900">Thanks for applying. A club director will review your details and be in touch soon.</p>
                    </div>
                )}
            </div>
        </main>
    );
}

// The card step's outcome, shown when Stripe or a card link sends the
// applicant back to /apply?card=<state>.
function CardStatus({ state, retryUrl }: { state: CardState; retryUrl: string | null }) {
    const copy: Record<CardState, { title: string; body: string }> = {
        saved: {
            title: 'Application received',
            body: 'Thanks for applying. Your card is saved and has not been charged. A club director will review your details and be in touch soon. If you are approved, your membership starts that day.',
        },
        processing: {
            title: 'Application received',
            body: 'Thanks for applying. We are still confirming your card with Stripe, so there is nothing more to do. A club director will review your details and be in touch soon.',
        },
        skipped: {
            title: 'Your card is not saved yet',
            body: 'We received your application, but your card was not saved. Save it now to finish. You will not be charged unless your application is approved.',
        },
        closed: {
            title: 'Application already reviewed',
            body: 'This application has already been reviewed, so there is no card to save. Questions? Email team@thinkbiz.solutions.',
        },
        invalid: {
            title: 'This link does not work',
            body: 'This card link is not valid. Please use the link from your email, or contact team@thinkbiz.solutions.',
        },
        error: {
            title: 'Something went wrong',
            body: 'We could not open the card page. Please try the link from your email again in a minute, or contact team@thinkbiz.solutions.',
        },
    };
    const { title, body } = copy[state];
    return (
        <div className="text-center py-6">
            <h2 className="text-3xl font-bold leading-snug text-foreground mb-4">{title}</h2>
            <div className="border-t-4 border-primary w-16 mx-auto mb-4"></div>
            <p className="text-base leading-relaxed text-gray-900">{body}</p>
            {state === 'skipped' && retryUrl && (
                <a href={retryUrl} className="mt-6 inline-block w-full bg-primary text-white hover:bg-secondary rounded-lg px-6 py-3 font-semibold transition-colors duration-200">
                    Save my card
                </a>
            )}
        </div>
    );
}

// Confirms the pick with where and when the club meets, so applicants can tell
// apart clubs that share a city and meeting time.
function SelectedClub({ club }: { club: ClubPickerOption }) {
    const when = [club.day_of_week, club.start_time].filter(Boolean).join(' at ');
    return (
        <div className="mt-2 rounded-lg border border-gray-100 bg-gray-50 px-3 py-2 text-sm text-gray-700">
            {club.display_name && <p className="font-semibold text-gray-900">{club.display_name}</p>}
            {when && <p>Meets {when}</p>}
            {club.venue_name && <p>{club.venue_name}</p>}
            {club.address && <p>{club.address}</p>}
        </div>
    );
}