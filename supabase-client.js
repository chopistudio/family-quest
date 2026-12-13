function createFamilyQuestClient(options) {
  return window.supabase.createClient(
    'https://mxrgsomyrqnlqemwmpxk.supabase.co',
    'sb_publishable_lSrxcjB2l_tgJiTnGK-sUQ_TleWCSuG',
    options
  );
}

window.familyQuestSupabase = createFamilyQuestClient();
