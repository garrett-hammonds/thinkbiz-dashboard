'use server';

import { createClient } from '@/utils/supabase/server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { sendMemberAppOnboardingEmail } from '@/lib/notifications/memberApp';

export async function updateUserPassword(formData: FormData) {
  const password = formData.get('password') as string;
  const confirmPassword = formData.get('confirmPassword') as string;

  if (!password || password.length < 8) {
    redirect('/update-password?message=Password must be at least 8 characters');
  }
  // Basic strength check: require a mix so a password isn't just "aaaaaaaa".
  // Supabase enforces its own project-level rules too; this is the app-side floor.
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    redirect('/update-password?message=Password must include both letters and numbers');
  }
  if (password !== confirmPassword){
    redirect('/update-password?message=Passwords do not match');
  }

  const supabase = await createClient();
  // getUser() validates the token with Supabase, unlike getSession() which just
  // reads the cookie. If the recovery/invite link didn't establish a session
  // (expired or already used), send them to "Forgot password" to self-serve.
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login?message=Your link expired before you set a password. Use "Forgot password" to get a fresh one.');
  }

  const { error } = await supabase.auth.updateUser({ password });

  if (error) {
    redirect(`/update-password?message=${encodeURIComponent(error.message)}`);
  }

  // First password for a new member: send the mobile app onboarding email.
  // Sends once per member (resets are a no-op) and never throws.
  await sendMemberAppOnboardingEmail(user.id);

  // Keep the member signed in and drop them straight into the app. The dashboard
  // routes them on to onboarding (if their profile isn't complete) and then to
  // the membership paywall (if they haven't paid) — no need to make someone who
  // just set a password type it again.
  revalidatePath('/', 'layout');
  redirect('/dashboard');
}
