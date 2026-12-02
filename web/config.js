/* Phoenix Terminal (Vercel) — which Supabase project to read.
   supaKey is the project's PUBLISHABLE key (sb_publishable_…): it is meant to be public, like Phoenix's app has today.
   It can only read what the database rules allow, and every Phoenix view needs a signed-in person on allowed_users.
   Never put a secret or service-role key here. */
window.PX_CONFIG = {
  supaUrl: "https://xxvtefgkkyrzglkgsspb.supabase.co",
  supaKey: "sb_publishable_hqnUixV2d829RcRhTsU-qw_2OqyzCPx",
  vapidPublic: "BOs2sO195s9ra32U4LMH8CU6m3QM5SKLwtmPPDFddKtb_j-rHSsvm3CW3IslbCANAMxj3qSTJNfBIbogfxhtStc"   // copied with push_config
};
