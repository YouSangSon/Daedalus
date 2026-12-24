#!/usr/bin/env node
// 마이그레이션 SQL Docker 왕복 시험 (DESIGN 26.4 "검증"). 느려서 Vitest 기본 실행에는 넣지 않는다.
//   node scripts/migration-check.mjs [postgres mysql mssql oracle] [--pair 이름] [--keep]
// 고정 쌍(src/erd/migrate/fixtures)마다 방언의 컨테이너에서:
//   1. 지금 DBML을 내보낸 SQL로 B를, 기준 DBML을 내보낸 SQL로 A를 만들고 두 카탈로그가 다른지 본다
//   2. 사용자가 받는 그대로의 SQL(주석 그대로)을 A에 실행해 오류가 없는지 본다
//   3. A를 새로 만들어 includeDestructive SQL을 실행하고, 카탈로그가 B와 같은지 본다
// 지원하지 않는 변경이 든 쌍은 3을 빼고 경고가 나오는지만 본다. 컨테이너는 끝나면 지운다(--keep이면 남긴다).
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Parser } from "@dbml/core";
import { buildMigration } from "../src/erd/migrate/index.ts";
import { diffSchemas } from "../src/erd/migrate/diff.ts";
import { dbmlToSql } from "../src/erd/sqlCore.ts";
import { snapshot } from "../src/erd/migrate/snapshot.ts";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "../src/erd/migrate/fixtures");
const PASSWORD = "M10_check_pw1";
const ALL = ["postgres", "mysql", "mssql", "oracle"];

const args = process.argv.slice(2);
const keep = args.includes("--keep");
const onlyPair = args.includes("--pair") ? args[args.indexOf("--pair") + 1] : null;
const dialects = args.filter((a) => ALL.includes(a));

function docker(argv, input) {
  const r = spawnSync("docker", argv, { input, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { ok: r.status === 0, out: r.stdout ?? "", err: `${r.stderr ?? ""}${r.error ? String(r.error) : ""}` };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 이미지마다 준비 문구를 stdout·stderr 중 어디에 쓰는지 달라서 둘을 합쳐 본다
const logs = (c) => {
  const r = docker(["logs", c]);
  return r.out + r.err;
};

// 방언마다: 컨테이너 설정, 준비 확인, 초기화, SQL 실행, 카탈로그(한 줄에 하나, | 로 나눈 문자열)
const DBS = {
  postgres: {
    image: "postgres:18.1-alpine",
    env: [`POSTGRES_PASSWORD=${PASSWORD}`],
    ready: (c) => logs(c).includes("PostgreSQL init process complete") && docker(["exec", c, "pg_isready", "-U", "postgres"]).ok,
    psql: (c, db, input, extra = []) => docker(["exec", "-i", c, "psql", "-X", "-q", "-U", "postgres", "-d", db, "-v", "ON_ERROR_STOP=1", ...extra], input),
    reset(c) {
      return this.psql(c, "postgres", "DROP DATABASE IF EXISTS t WITH (FORCE);\nCREATE DATABASE t;\n");
    },
    run(c, sql) {
      return this.psql(c, "t", sql);
    },
    catalog(c) {
      const ns = "n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%'";
      const q = `
SELECT 'T|' || n.nspname || '.' || c.relname || '|' || coalesce(obj_description(c.oid, 'pg_class'), '')
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind = 'r' AND ${ns}
UNION ALL
SELECT 'C|' || n.nspname || '.' || c.relname || '|' || a.attname || '|' || format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull || '|' ||
       coalesce(pg_get_expr(d.adbin, d.adrelid), '') || '|' || a.attidentity::text || '|' || coalesce(col_description(c.oid, a.attnum), '')
  FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
  LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
 WHERE c.relkind = 'r' AND ${ns} AND a.attnum > 0 AND NOT a.attisdropped
UNION ALL
SELECT 'I|' || n.nspname || '.' || c.relname || '|' || ic.relname || '|' || i.indisunique || '|' || i.indisprimary || '|' || am.amname || '|' ||
       (SELECT string_agg(pg_get_indexdef(i.indexrelid, k, true), ',' ORDER BY k) FROM generate_series(1, i.indnkeyatts) k)
  FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid JOIN pg_class ic ON ic.oid = i.indexrelid
  JOIN pg_am am ON am.oid = ic.relam JOIN pg_namespace n ON n.oid = c.relnamespace WHERE ${ns}
UNION ALL
SELECT CASE con.contype WHEN 'f' THEN 'F' ELSE 'K' END || '|' || n.nspname || '.' || c.relname || '|' || con.conname || '|' || pg_get_constraintdef(con.oid)
  FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE con.contype IN ('f', 'c') AND ${ns}
UNION ALL
SELECT 'E|' || n.nspname || '.' || t.typname || '|' || string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder)
  FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid JOIN pg_namespace n ON n.oid = t.typnamespace GROUP BY n.nspname, t.typname;`;
      return this.psql(c, "t", q, ["-A", "-t"]);
    },
  },

  mysql: {
    image: "mysql:8.4",
    env: [`MYSQL_ROOT_PASSWORD=${PASSWORD}`],
    ready: (c) => /ready for connections.*port: 3306/.test(logs(c)),
    mysql: (c, input, extra = []) => docker(["exec", "-i", c, "mysql", "-uroot", `-p${PASSWORD}`, ...extra], input),
    reset(c) {
      const list = this.mysql(c, "SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME NOT IN ('mysql', 'sys', 'information_schema', 'performance_schema');", ["-N", "-B"]);
      if (!list.ok) return list;
      const drops = list.out.split("\n").filter(Boolean).map((s) => `DROP DATABASE \`${s}\`;`).join("\n");
      // 다른 데이터베이스의 표를 참조하는 외래키가 있으면 지우는 순서가 막히므로 이 세션에서만 검사를 끈다
      return this.mysql(c, `SET FOREIGN_KEY_CHECKS = 0;\n${drops}\nCREATE DATABASE t;\n`);
    },
    run(c, sql) {
      return this.mysql(c, sql, ["t"]);
    },
    catalog(c) {
      const sys = "('mysql', 'sys', 'information_schema', 'performance_schema')";
      const q = `
SELECT CONCAT('T|', TABLE_SCHEMA, '.', TABLE_NAME, '|', TABLE_COMMENT) FROM information_schema.TABLES WHERE TABLE_SCHEMA NOT IN ${sys} AND TABLE_TYPE = 'BASE TABLE'
UNION ALL
SELECT CONCAT('C|', TABLE_SCHEMA, '.', TABLE_NAME, '|', COLUMN_NAME, '|', COLUMN_TYPE, '|', IS_NULLABLE, '|', IFNULL(COLUMN_DEFAULT, '<null>'), '|', EXTRA, '|', COLUMN_COMMENT)
  FROM information_schema.COLUMNS WHERE TABLE_SCHEMA NOT IN ${sys}
UNION ALL
SELECT CONCAT('I|', TABLE_SCHEMA, '.', TABLE_NAME, '|', INDEX_NAME, '|', NON_UNIQUE, '|', INDEX_TYPE, '|', GROUP_CONCAT(IFNULL(COLUMN_NAME, EXPRESSION) ORDER BY SEQ_IN_INDEX))
  FROM information_schema.STATISTICS WHERE TABLE_SCHEMA NOT IN ${sys} GROUP BY TABLE_SCHEMA, TABLE_NAME, INDEX_NAME, NON_UNIQUE, INDEX_TYPE
UNION ALL
SELECT CONCAT('F|', k.TABLE_SCHEMA, '.', k.TABLE_NAME, '|', k.CONSTRAINT_NAME, '|', GROUP_CONCAT(k.COLUMN_NAME ORDER BY k.ORDINAL_POSITION), '>',
              k.REFERENCED_TABLE_SCHEMA, '.', k.REFERENCED_TABLE_NAME, '(', GROUP_CONCAT(k.REFERENCED_COLUMN_NAME ORDER BY k.ORDINAL_POSITION), ') ', r.DELETE_RULE, ' ', r.UPDATE_RULE)
  FROM information_schema.KEY_COLUMN_USAGE k JOIN information_schema.REFERENTIAL_CONSTRAINTS r
    ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME AND r.TABLE_NAME = k.TABLE_NAME
 WHERE k.TABLE_SCHEMA NOT IN ${sys} AND k.REFERENCED_TABLE_NAME IS NOT NULL
 GROUP BY k.TABLE_SCHEMA, k.TABLE_NAME, k.CONSTRAINT_NAME, k.REFERENCED_TABLE_SCHEMA, k.REFERENCED_TABLE_NAME, r.DELETE_RULE, r.UPDATE_RULE
UNION ALL
SELECT CONCAT('K|', t.TABLE_SCHEMA, '.', t.TABLE_NAME, '|', t.CONSTRAINT_NAME, '|', c.CHECK_CLAUSE)
  FROM information_schema.TABLE_CONSTRAINTS t JOIN information_schema.CHECK_CONSTRAINTS c ON c.CONSTRAINT_SCHEMA = t.CONSTRAINT_SCHEMA AND c.CONSTRAINT_NAME = t.CONSTRAINT_NAME
 WHERE t.CONSTRAINT_TYPE = 'CHECK' AND t.TABLE_SCHEMA NOT IN ${sys};`;
      return this.mysql(c, q, ["-N", "-B", "t"]);
    },
  },


  mssql: {
    image: "mcr.microsoft.com/mssql/server:2022-latest",
    platform: "linux/amd64", // amd64 전용 이미지. Apple Silicon에서는 Rosetta를 쓰는 Docker(DOCKER_HOST)에서 돌린다
    // 내보내기는 주석 값을 N 없이 '…'로 쓴다. 기본 정렬 규칙에서는 한글이 ??가 되므로 UTF-8 정렬 규칙으로 띄운다
    env: ["ACCEPT_EULA=Y", `MSSQL_SA_PASSWORD=${PASSWORD}`, "MSSQL_COLLATION=Latin1_General_100_CI_AS_SC_UTF8"],
    ready: (c) => logs(c).includes("SQL Server is now ready for client connections") && DBS.mssql.sqlcmd(c, "master", "SELECT 1").ok,
    sqlcmd: (c, db, input, extra = []) =>
      docker(["exec", "-i", c, "/opt/mssql-tools18/bin/sqlcmd", "-S", "localhost", "-U", "sa", "-P", PASSWORD, "-C", "-I", "-b", "-f", "65001", "-d", db, "-i", "/dev/stdin", ...extra], input),
    reset(c) {
      return this.sqlcmd(c, "master", "IF DB_ID('t') IS NOT NULL BEGIN ALTER DATABASE t SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE t; END\nGO\nCREATE DATABASE t;\nGO\n");
    },
    run(c, sql) {
      return this.sqlcmd(c, "t", `${sql}\nGO\n`);
    },
    catalog(c) {
      const tbl = "JOIN sys.tables t ON t.object_id = {o} JOIN sys.schemas s ON s.schema_id = t.schema_id";
      const on = (o) => tbl.replace("{o}", o);
      const cols = (from, join, where, order) => `(SELECT STRING_AGG(x.name, ',') WITHIN GROUP (ORDER BY ${order}) FROM ${from} JOIN sys.columns x ON ${join} WHERE ${where})`;
      const q = `SET NOCOUNT ON;
SELECT 'T|' + s.name + '.' + t.name + '|' + ISNULL(CONVERT(nvarchar(max), p.value), '') FROM sys.tables t JOIN sys.schemas s ON s.schema_id = t.schema_id
  LEFT JOIN sys.extended_properties p ON p.class = 1 AND p.major_id = t.object_id AND p.minor_id = 0 AND p.name = 'Table_Description'
UNION ALL
SELECT 'C|' + s.name + '.' + t.name + '|' + c.name + '|' + ty.name + '(' + CONVERT(varchar(10), c.max_length) + ',' + CONVERT(varchar(10), c.precision) + ',' + CONVERT(varchar(10), c.scale) + ')|' +
       CONVERT(varchar(1), c.is_nullable) + '|' + ISNULL(d.definition, '') + '|' + CONVERT(varchar(1), c.is_identity) + '|' + ISNULL(CONVERT(nvarchar(max), p.value), '')
  FROM sys.columns c ${on("c.object_id")} JOIN sys.types ty ON ty.user_type_id = c.user_type_id
  LEFT JOIN sys.default_constraints d ON d.parent_object_id = c.object_id AND d.parent_column_id = c.column_id
  LEFT JOIN sys.extended_properties p ON p.class = 1 AND p.major_id = c.object_id AND p.minor_id = c.column_id AND p.name = 'Column_Description'
UNION ALL
SELECT 'I|' + s.name + '.' + t.name + '|' + i.name + '|' + CONVERT(varchar(1), i.is_unique) + '|' + CONVERT(varchar(1), i.is_primary_key) + '|' +
       ${cols("sys.index_columns ic", "x.object_id = ic.object_id AND x.column_id = ic.column_id", "ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.key_ordinal > 0", "ic.key_ordinal")}
  FROM sys.indexes i ${on("i.object_id")} WHERE i.type > 0
UNION ALL
SELECT 'F|' + s.name + '.' + t.name + '|' + f.name + '|' +
       ${cols("sys.foreign_key_columns fc", "x.object_id = fc.parent_object_id AND x.column_id = fc.parent_column_id", "fc.constraint_object_id = f.object_id", "fc.constraint_column_id")} + '>' +
       OBJECT_SCHEMA_NAME(f.referenced_object_id) + '.' + OBJECT_NAME(f.referenced_object_id) + '(' +
       ${cols("sys.foreign_key_columns fc", "x.object_id = fc.referenced_object_id AND x.column_id = fc.referenced_column_id", "fc.constraint_object_id = f.object_id", "fc.constraint_column_id")} + ') ' +
       f.delete_referential_action_desc COLLATE DATABASE_DEFAULT + ' ' + f.update_referential_action_desc COLLATE DATABASE_DEFAULT
  FROM sys.foreign_keys f ${on("f.parent_object_id")}
UNION ALL
SELECT 'K|' + s.name + '.' + t.name + '|' + k.name + '|' + k.definition FROM sys.check_constraints k ${on("k.parent_object_id")};`;
      return this.sqlcmd(c, "t", `${q}\nGO\n`, ["-h", "-1", "-y", "8000"]);
    },
  },

  oracle: {
    image: "gvenzl/oracle-free:slim",
    env: [`ORACLE_PASSWORD=${PASSWORD}`],
    ready: (c) => logs(c).includes("DATABASE IS READY TO USE"),
    // 시스템 계정으로 접속하고 기본 스키마만 T로 돌린다. CREATE USER(DBML 스키마)에 권한이 필요해서다
    sqlplus: (c, body) =>
      docker(
        ["exec", "-i", c, "sqlplus", "-s", "-L", `system/${PASSWORD}@//localhost/FREEPDB1`],
        `WHENEVER SQLERROR EXIT FAILURE\nSET DEFINE OFF\nSET SQLBLANKLINES ON\nSET FEEDBACK OFF\nSET HEADING OFF\nSET PAGESIZE 0\nSET LINESIZE 32767\nSET TRIMOUT ON\n${body}\nEXIT\n`,
      ),
    users: "SELECT username FROM dba_users WHERE oracle_maintained = 'N' AND username <> 'PDBADMIN'",
    reset(c) {
      return this.sqlplus(
        c,
        `BEGIN\n  FOR u IN (${this.users}) LOOP EXECUTE IMMEDIATE 'DROP USER "' || u.username || '" CASCADE'; END LOOP;\nEND;\n/\nCREATE USER t IDENTIFIED BY "${PASSWORD}" DEFAULT TABLESPACE users QUOTA UNLIMITED ON users;`,
      );
    },
    run(c, sql) {
      return this.sqlplus(c, `ALTER SESSION SET CURRENT_SCHEMA = T;\n${sql}`);
    },
    catalog(c) {
      // DROP TABLE은 휴지통(BIN$)으로 가므로 뺀다. Oracle은 기본값을 없애지 못해 DEFAULT NULL을 기본값 없음과 같게 본다.
      // 기본값 텍스트는 적힌 그대로(뒤 줄바꿈 포함) 남아 앞뒤 공백을 떼고 대문자로 본다. identity 시퀀스 이름(ISEQ$$_번호)은 DB가 짓는다
      const own = `owner IN (${this.users})`;
      const live = "table_name NOT LIKE 'BIN$%'";
      const cols = (view, alias, pos) => `(SELECT LISTAGG(x.column_name, ',') WITHIN GROUP (ORDER BY x.${pos}) FROM ${view} x WHERE x.${view === "all_ind_columns" ? "index_owner" : "owner"} = ${alias}.owner AND x.${view === "all_ind_columns" ? "index_name" : "constraint_name"} = ${alias}.${view === "all_ind_columns" ? "index_name" : "constraint_name"})`;
      const q = `
SELECT 'T|' || t.owner || '.' || t.table_name || '|' || m.comments FROM all_tables t LEFT JOIN all_tab_comments m ON m.owner = t.owner AND m.table_name = t.table_name WHERE t.${own} AND t.dropped = 'NO' AND t.${live};
SELECT 'C|' || c.owner || '.' || c.table_name || '|' || c.column_name || '|' || c.data_type || '(' || c.data_precision || ',' || c.data_scale || ',' || c.char_length || ')|' || c.nullable || '|' ||
       REGEXP_REPLACE(CASE WHEN UPPER(TRIM(c.data_default_vc)) = 'NULL' THEN NULL ELSE REGEXP_REPLACE(c.data_default_vc, '^\\s+|\\s+$', '') END, 'ISEQ\\$\\$_[0-9]+', 'ISEQ') || '|' || c.identity_column || '|' || m.comments
  FROM all_tab_columns c LEFT JOIN all_col_comments m ON m.owner = c.owner AND m.table_name = c.table_name AND m.column_name = c.column_name
 WHERE c.${own} AND c.${live} AND c.table_name IN (SELECT table_name FROM all_tables WHERE owner = c.owner AND dropped = 'NO');
SELECT 'I|' || i.table_owner || '.' || i.table_name || '|' || i.index_name || '|' || i.uniqueness || '|' || ${cols("all_ind_columns", "i", "column_position")}
  FROM all_indexes i WHERE i.${own} AND i.${live};
SELECT CASE k.constraint_type WHEN 'R' THEN 'F' ELSE 'K' END || '|' || k.owner || '.' || k.table_name || '|' || k.constraint_name || '|' || k.constraint_type || '|' || ${cols("all_cons_columns", "k", "position")} || '|' ||
       k.search_condition_vc || '|' || r.owner || '.' || r.table_name || '(' || ${cols("all_cons_columns", "r", "position")} || ') ' || k.delete_rule || ' ' || k.deferrable || ' ' || k.deferred
  FROM all_constraints k LEFT JOIN all_constraints r ON r.owner = k.r_owner AND r.constraint_name = k.r_constraint_name
 WHERE k.${own} AND k.${live} AND k.constraint_type IN ('P', 'U', 'R', 'C') AND NOT (k.constraint_type = 'C' AND REGEXP_LIKE(k.search_condition_vc, '^"[^"]+" IS NOT NULL$'));`;
      return this.sqlplus(c, q);
    },
  },
};

/** DBML에 적은 이름만 비교한다. DB가 지은 이름은 * 로 바꾼다 */
function normalize(lines, names) {
  return lines
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const f = l.split("|");
      if (["I", "F", "K"].includes(f[0]) && !names.has(f[2])) f[2] = "*";
      return f.join("|");
    })
    .sort();
}

/** 카탈로그 줄 중 지워지는 표·컬럼의 것. 이름(f[2]) 뒤의 정의에서 이름을 단어로 찾는다. 표는 스키마를 빼고 맞춘다 */
function heldLines(lines, beforeText, afterText) {
  const snap = (text) => snapshot(new Parser().parse(text, "dbmlv2").normalize());
  const { changes } = diffSchemas(snap(beforeText), snap(afterText));
  const tables = changes.filter((c) => c.op === "dropTable").map((c) => c.table.id.name);
  const columns = changes.filter((c) => c.op === "dropColumn").map((c) => ({ table: c.table.name, column: c.column.name }));
  const word = (text, name) => new RegExp(`(^|[^\\p{L}\\p{N}_$])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}_$])`, "iu").test(text);
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  return lines.filter((l) => {
    const f = l.split("|");
    const table = f[1]?.split(".").pop() ?? "";
    const rest = f.slice(3).join("|");
    if (tables.some((t) => same(table, t) || (f[0] === "F" && word(rest, t)))) return true;
    return columns.some((c) => same(table, c.table) && (f[0] === "C" ? same(f[2], c.column) : ["I", "F", "K"].includes(f[0]) && word(rest, c.column)));
  });
}

function dbmlNames(...texts) {
  const names = new Set(["PRIMARY"]);
  for (const text of texts) {
    const s = snapshot(new Parser().parse(text, "dbmlv2").normalize());
    for (const t of s.tables) {
      t.indexes.forEach((i) => i.name && names.add(i.name));
      t.checks.forEach((c) => c.name && names.add(c.name));
    }
    s.foreignKeys.forEach((f) => f.name && names.add(f.name));
  }
  return names;
}

function diffLines(a, b) {
  const onlyA = a.filter((l) => !b.includes(l));
  const onlyB = b.filter((l) => !a.includes(l));
  return [...onlyA.map((l) => `  - 마이그레이션 결과에만: ${l}`), ...onlyB.map((l) => `  + 지금 DBML로 만든 DB에만: ${l}`)].join("\n");
}

async function start(dialect) {
  const db = DBS[dialect];
  const name = `daedalus-m10-${dialect}`;
  if (!docker(["inspect", "-f", "{{.State.Running}}", name]).out.includes("true")) {
    docker(["rm", "-f", "-v", name]);
    const r = docker(["run", "-d", "--name", name, ...(db.platform ? ["--platform", db.platform] : []), ...db.env.flatMap((e) => ["-e", e]), db.image]);
    if (!r.ok) throw new Error(`${dialect} 컨테이너를 띄우지 못했습니다: ${r.err}`);
  }
  const t0 = Date.now();
  while (!db.ready(name)) {
    if (Date.now() - t0 > 600_000) throw new Error(`${dialect} 컨테이너가 10분 안에 준비되지 않았습니다`);
    if (!docker(["inspect", "-f", "{{.State.Running}}", name]).out.includes("true")) throw new Error(`${dialect} 컨테이너가 멈췄습니다:\n${logs(name).split("\n").slice(-20).join("\n")}`);
    await sleep(2000);
  }
  console.log(`# ${dialect} 준비 (${Math.round((Date.now() - t0) / 1000)}초)`);
  return name;
}

function must(r, what) {
  if (!r.ok) throw new Error(`${what} 실패:\n${(r.err || r.out).trim().slice(0, 2000)}`);
  return r;
}

async function checkPair(dialect, c, pair) {
  const db = DBS[dialect];
  const before = readFileSync(join(FIXTURES, `${pair}.before.dbml`), "utf8");
  const after = readFileSync(join(FIXTURES, `${pair}.after.dbml`), "utf8");
  const only = after.match(/^\/\/ dialects: (.+)$/m)?.[1].split(/\s+/);
  if (only && !only.includes(dialect)) return { skipped: true };
  const header = { source: `${pair}.after.dbml`, base: `파일 ${pair}.before.dbml`, createdAt: "시험" };
  const asIs = await buildMigration(before, after, dialect, header);
  const full = await buildMigration(before, after, dialect, header, { includeDestructive: true });
  const names = dbmlNames(before, after);
  const catalog = () => normalize(must(db.catalog(c), "카탈로그 읽기").out, names);
  const build = async (text, what) => {
    must(db.reset(c), "초기화");
    must(db.run(c, await dbmlToSql(text, dialect)), `${what} DBML 내보내기 SQL 실행`);
  };

  await build(after, "지금");
  const b = catalog();
  await build(before, "기준");
  const a0 = catalog();
  if (JSON.stringify(a0) === JSON.stringify(b)) throw new Error("기준과 지금의 카탈로그가 같습니다. 추출기가 이 변경을 보지 못합니다");
  must(db.run(c, asIs), "주석 그대로의 마이그레이션 실행");
  // 주석 그대로 실행해도 지워질 표·컬럼과, 그것에 걸린 인덱스·키·CHECK·외래키는 기준 그대로 남아야 한다.
  // 다른 문을 막는 제약은 먼저 지우는데, 그때는 어느 표의 것인지 경고에 적혀 있어야 한다
  const a1 = new Set(catalog());
  const released = asIs.split("\n").filter((l) => /^-- \[\d+\] \(지움\) .*를 먼저 지웁니다/.test(l));
  const warned = (l) => /^[IFK]\|/.test(l) && released.some((w) => w.includes(l.split("|")[1].split(".").pop()));
  const lost = heldLines(a0, before, after).filter((l) => !a1.has(l) && !warned(l));
  if (lost.length > 0) throw new Error(`주석 그대로 실행했는데 지워질 것에 걸린 줄이 바뀌었습니다\n${lost.join("\n")}`);
  if (asIs.includes("(지원하지 않음)")) return { unsupported: true };
  if (/^-- \[\d+\] \(지원하지 않음\)/m.test(full)) throw new Error("includeDestructive에만 지원하지 않는 변경이 있습니다");
  await build(before, "기준");
  must(db.run(c, full), "includeDestructive 마이그레이션 실행");
  const a = catalog();
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`카탈로그가 다릅니다\n${diffLines(a, b)}`);
  return {};
}

const pairs = readdirSync(FIXTURES)
  .filter((f) => f.endsWith(".before.dbml"))
  .map((f) => f.slice(0, -".before.dbml".length))
  .filter((p) => !onlyPair || p === onlyPair)
  .sort();
let failed = 0;
for (const dialect of dialects.length > 0 ? dialects : ALL) {
  if (!DBS[dialect]) {
    console.log(`# ${dialect}: 아직 시험을 만들지 않았습니다`);
    failed++;
    continue;
  }
  let c;
  try {
    c = await start(dialect);
    for (const pair of pairs) {
      const t0 = Date.now();
      try {
        const r = await checkPair(dialect, c, pair);
        const note = r.skipped ? "건너뜀(이 방언은 고정 쌍이 대상에서 뺌)" : r.unsupported ? "지원하지 않는 변경: 경고와 주석 그대로 실행만 확인" : "같음";
        console.log(`ok   ${dialect} ${pair} — ${note} (${((Date.now() - t0) / 1000).toFixed(1)}초)`);
      } catch (e) {
        failed++;
        console.log(`FAIL ${dialect} ${pair} — ${e.message}`);
      }
    }
  } catch (e) {
    failed++;
    console.log(`FAIL ${dialect} — ${e.message}`);
  } finally {
    if (c && !keep) docker(["rm", "-f", "-v", c]);
  }
}
console.log(failed === 0 ? "# 모두 통과" : `# 실패 ${failed}건`);
process.exit(failed === 0 ? 0 : 1);
// 이 시험이 만든 컨테이너 이름: daedalus-m10-<방언>. 이미지는 지우지 않는다
