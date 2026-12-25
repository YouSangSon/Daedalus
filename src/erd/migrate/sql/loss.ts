// 타입을 바꿀 때 DB가 오류 없이 값을 깎는 짝을 알아본다 (DESIGN 26.4). 그런 문은 데이터를 잃는 문이라 주석으로 둔다.
// 넘치는 값에서 멈추는 짝(긴 문자열, 범위 밖 정수)은 데이터를 잃지 않으므로 여기서 다루지 않는다.

/** 타입이 담는 것. 앞 타입이 담던 것을 뒤 타입이 담지 못하면 값이 깎인다 */
type Holds =
  | { kind: "when"; parts: string; fraction: number } // parts: d 날짜, t 시각, z 시간대. fraction: 초 아래 자릿수(분까지만 담으면 -1)
  | { kind: "number"; digits: number; scale: number; float?: true } // 유효 자릿수, 소수 자릿수
  | { kind: "flag" } // 0과 1
  | { kind: "text"; codePage: boolean }; // codePage: 컬럼의 코드 페이지에 있는 글자만 담는다

const PARTS: Record<string, string> = { d: "날짜", t: "시각", z: "시간대" };

type Family = "postgres" | "mysql" | "mssql";
const when = (parts: string, fraction = 0): Holds => ({ kind: "when", parts, fraction });
const exact = (digits: number, scale = 0): Holds => ({ kind: "number", digits, scale });
// 배정밀도는 십진 15자리, 단정밀도는 6자리까지 어긋나지 않게 담는다
const float = (double: boolean, scale = Infinity): Holds => ({ kind: "number", digits: double ? 15 : 6, scale, float: true });

/** 모르는 타입이면 undefined */
function holds(dialect: Family, type: string): Holds | undefined {
  const pick = <T>(postgres: T, mysql: T, mssql: T) => ({ postgres, mysql, mssql })[dialect];
  const text = type.toLowerCase().replace(/(\[\d*\])+$/, "");
  const [p, s] = (/\(([^()]*)\)/.exec(text)?.[1] ?? "").split(",").map((x) => (/^\s*\d+\s*$/.test(x) ? Number(x) : undefined));
  const name = text.replace(/\([^()]*\)|\b(un)?signed\b|\bzerofill\b/g, " ").replace(/\s+/g, " ").trim();
  const fraction = p ?? pick(6, 0, 7);
  switch (name) {
    case "date":
      return when("d");
    case "time":
    case "time without time zone":
      return when("t", fraction);
    case "timetz":
    case "time with time zone":
      return when("tz", fraction);
    case "timestamp":
      return dialect === "mssql" ? undefined : when("dt", fraction); // SQL Server의 timestamp는 시각이 아니라 행 버전이다
    case "timestamp without time zone":
    case "datetime2":
      return when("dt", fraction);
    case "datetime":
      return when("dt", pick(6, fraction, 2.5)); // SQL Server의 datetime은 1/300초 단위라 2자리보다 많고 3자리보다 적다
    case "smalldatetime":
      return when("dt", -1);
    case "interval":
      return when("dt", fraction); // time으로 바꾸면 하루를 넘는 만큼 사라진다
    case "timestamptz":
    case "timestamp with time zone":
    case "datetimeoffset":
      return when("dtz", fraction);

    case "tinyint":
      return exact(3);
    case "smallint":
    case "int2":
    case "smallserial":
    case "serial2":
      return exact(5);
    case "mediumint":
      return exact(8);
    case "int":
    case "integer":
    case "int4":
    case "serial":
    case "serial4":
      return exact(10);
    case "bigint":
    case "int8":
    case "bigserial":
    case "serial8":
      return exact(19);
    case "decimal":
    case "numeric":
    case "dec":
      return p === undefined ? exact(pick(Infinity, 10, 18), pick(Infinity, 0, 0)) : exact(p, s);
    case "money":
      return exact(19, pick(2, 0, 4));
    case "smallmoney":
      return exact(10, 4);
    case "float":
      return dialect === "mysql" ? float(s === undefined && (p ?? 0) > 24, s) : float((p ?? 53) > 24);
    case "real":
      return float(dialect === "mysql");
    case "float4":
      return float(false);
    case "double":
    case "double precision":
    case "float8":
      return float(true, s);

    case "boolean":
    case "bool":
      return dialect === "mysql" ? exact(3) : { kind: "flag" };
    case "bit":
      return dialect === "mssql" ? { kind: "flag" } : undefined;

    case "char":
    case "varchar":
    case "text":
      return dialect === "mssql" ? { kind: "text", codePage: true } : undefined;
    case "nchar":
    case "nvarchar":
    case "ntext":
      return dialect === "mssql" ? { kind: "text", codePage: false } : undefined;
  }
}

/** 오류 없이 무엇이 사라지는지. 깎이지 않거나 모르는 짝이면 undefined. 타입은 그 방언의 SQL에 쓰는 글이다 */
export function lossOf(dialect: Family, from: string, to: string): string | undefined {
  const a = holds(dialect, from);
  const b = holds(dialect, to);
  if (a?.kind === "when" && b?.kind === "when") {
    const gone = [...a.parts].filter((x) => !b.parts.includes(x));
    // PostgreSQL은 시간대를 뗄 때 실행하는 세션의 시간대로 바꾼 값을 남긴다
    const zone = dialect === "postgres" && gone.includes("z") ? ". 남는 값은 실행하는 세션의 시간대(SHOW timezone)로 바꾼 것입니다" : "";
    if (gone.length > 0) return `값에서 ${gone.map((x) => PARTS[x]).join("·")} 부분이 사라집니다${zone}`;
    if (a.parts.includes("t") && a.fraction > b.fraction) return b.fraction < 0 ? "초가 반올림되어 분까지만 남습니다" : "초 아래 자릿수가 반올림되거나 잘립니다";
  }
  if (a?.kind === "number") {
    // PostgreSQL은 int4만 boolean으로 캐스트한다. 다른 수는 오류로 멈춘다
    if (b?.kind === "flag" && (dialect !== "postgres" || /^(int|integer|int4|serial4?)(\[|$)/i.test(from))) return "0이 아닌 값이 모두 1(참)이 됩니다";
    if (b?.kind === "number" && a.scale > b.scale) return "소수 부분이 반올림되거나 잘립니다";
    if (b?.kind === "number" && b.float && a.digits > b.digits) return `유효 숫자가 ${b.digits}자리를 넘는 값이 어림값으로 바뀝니다`;
  }
  if (a?.kind === "text" && b?.kind === "text" && !a.codePage && b.codePage) return "컬럼 데이터 정렬의 코드 페이지에 없는 글자가 ?로 바뀝니다";
}
