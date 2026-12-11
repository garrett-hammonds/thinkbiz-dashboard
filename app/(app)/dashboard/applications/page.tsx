import { createClient } from '@/utils/supabase/server';
import { redirect } from 'next/navigation';
import ApproveButton from './ApproveButton';
import { DenyButton } from './DenyButton';
import { SendCardLinkButton } from './SendCardLinkButton';
import { isBillingEnabled } from '@/lib/stripe/client';
import { getMemberForUser } from '@/utils/supabase/getMember';
import { getSelectedClubId } from '@/utils/activeClub';

type ApplicationRow = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  company_name: string | null;
  title: string | null;
  bio: string | null;
  clubs: { name: string | null } | null;
  club_seats?: { industry: string | null; status: string | null; member_id: string | null } | null;
  card_saved_at?: string | null;
  card_brand?: string | null;
  card_last4?: string | null;
};

// "Visa ending 4242", or a plain fallback when Stripe gave no card details.
function cardLabel(app: ApplicationRow): string {
  const brand = app.card_brand ? app.card_brand.charAt(0).toUpperCase() + app.card_brand.slice(1) : 'Card';
  return app.card_last4 ? `${brand} ending ${app.card_last4}` : 'Card saved';
}

export default async function ApplicationsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const memberData = await getMemberForUser(supabase, user);

  if (!memberData || (!memberData.is_admin && !memberData.club_director)) {
    redirect('/access-denied');
  }

  if (!memberData.profile_completed_at) {
    redirect('/onboarding');
  }

  // Admins review every club's applications by default. When an admin picks a
  // specific club in the switcher, scope to that club so the queue matches the
  // rest of their view. Directors are always limited to their own club — and a
  // director with no club assignment sees nothing (never the whole network).
  const isAdmin = !!memberData.is_admin;
  const scopeClubId = isAdmin
    ? await getSelectedClubId()
    : memberData.current_club_id ?? null;

  const buildQuery = (fields: string) => {
    let q = supabase
      .from('pending_applications')
      .select(fields)
      .eq('status', 'pending');
    if (scopeClubId) {
      q = q.eq('club_id', scopeClubId);
    }
    return q;
  };
  // The requested seat joins through pending_applications.seat_id. Until that
  // migration has run, fall back to the plain list so the queue still loads.
  const loadApplications = async (): Promise<ApplicationRow[] | null> => {
    const withSeat = await buildQuery('*, clubs(name), club_seats(industry, status, member_id)');
    if (!withSeat.error) return withSeat.data as unknown as ApplicationRow[] | null;
    return (await buildQuery('*, clubs(name)')).data as unknown as ApplicationRow[] | null;
  };
  // Only run the query when there's something in scope: an admin (all clubs or a
  // selected one) or a director with a club. A director without a club gets an
  // empty queue rather than the whole network.
  const applications = isAdmin || scopeClubId ? await loadApplications() : null;
  const billingOn = isBillingEnabled();

  // Surface the active scope so an admin knows whether they're seeing one club
  // or the whole network.
  let scopeLabel = isAdmin ? 'Across all clubs' : 'No club assigned';
  if (scopeClubId) {
    const { data: scopeClub } = await supabase
      .from('clubs')
      .select('name, display_name')
      .eq('id', scopeClubId)
      .maybeSingle();
    const name = scopeClub?.display_name || scopeClub?.name;
    scopeLabel = name ? `For ${name}` : 'For the selected club';
  }

  return (
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <h1 className="mb-1 text-3xl sm:text-4xl font-black leading-tight tracking-tight text-foreground">Pending Applications</h1>
        <p className="mb-8 text-sm font-medium text-muted-foreground">{scopeLabel}</p>

        {!applications || applications.length === 0 ? (
          <p className="text-muted-foreground">No pending applications</p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {applications.map((app) => (
              <div 
                key={app.id} 
                className="bg-white rounded-xl border border-gray-100 shadow-card transition-all duration-200 hover:shadow-card-hover hover:-translate-y-[2px] flex flex-col gap-4 p-6"
              >
                <div>
                  <h2 className="text-2xl font-bold leading-snug text-foreground">{app.first_name} {app.last_name}</h2>
                  <p className="break-words text-gray-500 text-sm font-medium">{app.email} {app.phone ? `• ${app.phone}` : ''}</p>
                </div>
                
                <div>
                  <p className="text-gray-500 text-sm font-medium">Company</p>
                  <p className="text-gray-900 text-base">{app.company_name} - {app.title}</p>
                </div>
                
                <div>
                  <p className="text-gray-500 text-sm font-medium">Requested Club</p>
                  <p className="text-gray-900 text-base">{app.clubs?.name || 'N/A'}</p>
                </div>

                <div>
                  <p className="text-gray-500 text-sm font-medium">Requested Seat</p>
                  <p className="text-gray-900 text-base">
                    {app.club_seats?.industry || 'None picked'}
                    {app.club_seats && (app.club_seats.status !== 'open' || app.club_seats.member_id) && (
                      <span className="ml-2 text-sm font-semibold text-red-600">Now taken</span>
                    )}
                  </p>
                  {app.club_seats && app.club_seats.status === 'open' && !app.club_seats.member_id && (
                    <p className="text-gray-500 text-sm">Assigned to them when you approve.</p>
                  )}
                </div>
                
                {billingOn && (
                  <div>
                    <p className="text-gray-500 text-sm font-medium">Membership Dues</p>
                    {app.card_saved_at ? (
                      <>
                        <p className="text-gray-900 text-base">{cardLabel(app)}</p>
                        <p className="text-gray-500 text-sm">Not charged yet. Their membership starts on this card when you approve.</p>
                      </>
                    ) : (
                      <>
                        <p className="text-base font-semibold text-amber-700">No card on file</p>
                        <p className="text-gray-500 text-sm">
                          You can still approve. They will be asked to start their membership when they first sign in.
                        </p>
                        <div className="mt-1"><SendCardLinkButton applicationId={app.id} /></div>
                      </>
                    )}
                  </div>
                )}

                {app.bio && (
                  <div>
                    <p className="text-gray-500 text-sm font-medium">Bio</p>
                    <p className="text-gray-900 text-base line-clamp-3">{app.bio}</p>
                  </div>
                )}
                
                <div className="mt-auto pt-4 border-t border-gray-100 flex gap-3">
                  <ApproveButton applicationId={app.id} />
                  <DenyButton applicationId={app.id} />
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
  );
}
