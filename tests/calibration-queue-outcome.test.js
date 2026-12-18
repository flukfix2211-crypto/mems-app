"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const { PGlite } = require("@electric-sql/pglite");

test("calibration outcomes are writable only by authorized users on active registrations", async () => {
  const db = new PGlite();
  const actor = "00000000-0000-4000-8000-000000000001";
  try {
    await db.exec(`
      create role authenticated;
      create role anon;
      create schema private;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.test_user', true), '')::uuid
      $$;
      create function private.has_permission(p text) returns boolean language sql stable as $$
        select p = 'calibration' and current_setting('request.test_user', true) = '${actor}'
      $$;
      grant usage on schema private, auth to authenticated;
      create table public.mems_calibration_tools(id int primary key, tool_code text, trashed_at timestamptz);
      insert into public.mems_calibration_tools values (1,'duplicate',null),(2,'duplicate',null),(3,'trash',now());
      alter table public.mems_calibration_tools enable row level security;
      revoke all on public.mems_calibration_tools from public, anon, authenticated;
      grant select on public.mems_calibration_tools to authenticated;
      create policy reader on public.mems_calibration_tools for select to authenticated
         using ((select private.has_permission('calibration')) and trashed_at is null);
    `);
    const migration = fs.readdirSync(path.join(__dirname, "../supabase/migrations")).find(name => name.endsWith("_calibration_queue_outcome.sql"));
    await db.exec(fs.readFileSync(path.join(__dirname, "../supabase/migrations", migration), "utf8"));
    await db.exec("update mems_calibration_tools set outcome_status='damaged', outcome_reason='old reason' where id=2");
    const optional = fs.readdirSync(path.join(__dirname, "../supabase/migrations")).find(name => name.endsWith("_calibration_optional_outcome_reason.sql"));
    await db.exec(fs.readFileSync(path.join(__dirname, "../supabase/migrations", optional), "utf8"));
    assert.equal((await db.query("select outcome_reason from mems_calibration_tools where id=2")).rows[0].outcome_reason, "old reason");
    await db.exec("update mems_calibration_tools set outcome_status=null, outcome_reason='' where id=2");

    const patch = (id, status, reason) => db.query(
      "update mems_calibration_tools set outcome_status=$2,outcome_reason=$3 where id=$1 returning id,outcome_status,outcome_reason,outcome_updated_at,outcome_updated_by",
      [id, status, reason]
    );

    await db.exec("set role anon");
    await assert.rejects(() => patch(1, "failed", "reason"), {code:"42501"});
    await db.exec("reset role; set role authenticated");
    assert.equal((await patch(1, "failed", "reason")).rows.length, 0);
    await db.query("select set_config('request.test_user',$1,false)", [actor]);
    await assert.rejects(() => patch(1, "failed", " \t\n"), {code:"23514"});
    await assert.rejects(() => patch(1, "wrong", "reason"), {code:"23514"});
    await assert.rejects(() => patch(1, "damaged", "x".repeat(1001)), {code:"23514"});
    assert.equal((await patch(3, "damaged", "reason")).rows.length, 0);
    await assert.rejects(() => db.exec("update mems_calibration_tools set tool_code='rewrite' where id=1"), {code:"42501"});

    const first = (await patch(1, "damaged", "")).rows[0];
    assert.equal(first.outcome_updated_by, actor);
    assert.equal(first.outcome_status, "damaged");
    assert.equal(first.outcome_reason, "");
    assert(first.outcome_updated_at);
    const updated = (await patch(1, "failed", "ค่าเกินเกณฑ์")).rows[0];
    assert.equal(updated.outcome_reason, "ค่าเกินเกณฑ์");
    assert.equal((await db.query("select outcome_status from mems_calibration_tools where id=2")).rows[0].outcome_status, null);
    assert.equal((await db.query("update mems_calibration_tools set outcome_reason='stale' where id=1 and outcome_updated_at is null returning id")).rows.length, 0);

    await db.exec("reset role; update mems_calibration_tools set trashed_at=now() where id=1; set role authenticated");
    assert.equal((await db.query("select id from mems_calibration_tools where id=1")).rows.length, 0);
    assert.equal((await patch(1, "damaged", "hidden")).rows.length, 0);
    await db.exec("reset role; update mems_calibration_tools set trashed_at=null where id=1; set role authenticated");
    assert.equal((await db.query("select outcome_reason from mems_calibration_tools where id=1")).rows[0].outcome_reason, "ค่าเกินเกณฑ์");
  } finally {
    await db.close();
  }
});
