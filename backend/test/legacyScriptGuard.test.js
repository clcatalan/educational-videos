const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { assertLegacyScriptAllowed } = require("../db/legacyScriptGuard");

const valid = {name:"educational_videos_disposable",schema:"public",client_local:true,server_local:true,
  phase1_mapping:false,phase2_orders:false,phase1_columns:false,approved_or_legacy_constraint:false};
const env = {ALLOW_LEGACY_DISPOSABLE_DB:"educational_videos_disposable"};
test("legacy scripts require explicit opt-in before any query",async()=>{
  let called=false;
  await assert.rejects(assertLegacyScriptAllowed({query:async()=>{called=true}},{}));
  assert.equal(called,false);
});
test("legacy scripts refuse original, remote, and current-study databases",async()=>{
  for (const row of [
    {...valid,name:"tmr_lectures"}, {...valid,name:"tmr_phase1_test"},
    {...valid,client_local:false}, {...valid,server_local:false}, {...valid,schema:"other"},
    {...valid,phase1_mapping:true}, {...valid,phase2_orders:true},
    {...valid,phase1_columns:true}, {...valid,approved_or_legacy_constraint:true}
  ]) await assert.rejects(assertLegacyScriptAllowed({query:async()=>({rows:[row]})},env));
  await assertLegacyScriptAllowed({query:async()=>({rows:[valid]})},env);
});
test("both legacy entry points guard before mutations and avoid group rewrites",()=>{
  const migrate=fs.readFileSync(require.resolve("../db/migrate"),"utf8");
  const seed=fs.readFileSync(require.resolve("../db/seed"),"utf8");
  assert.ok(migrate.indexOf("await assertLegacyScriptAllowed(db)") < migrate.indexOf("CREATE TABLE"));
  assert.ok(seed.indexOf("await assertLegacyScriptAllowed(db)") < seed.indexOf("TRUNCATE"));
  assert.ok(!/DROP CONSTRAINT IF EXISTS users_study_group_check/.test(migrate));
  assert.ok(!/UPDATE users SET study_group/.test(migrate));
  assert.ok(!/DO UPDATE SET study_group/.test(migrate));
});