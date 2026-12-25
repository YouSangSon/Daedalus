// 켜진 Windows 앱의 화면에 붙어 평면도에 시험 문서가 보이는지 확인하고 smoke.png를 남긴다(windows.yml이 부른다).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(what, get) {
  for (let i = 0; i < 60; i++) {
    const value = await get().catch(() => null);
    if (value) return value;
    await wait(1000);
  }
  throw new Error(`60초 안에 되지 않음: ${what}`);
}
/** 화면 하나에 붙는다. 출처가 다른 iframe은 따로 붙어야 하는 화면이다 */
async function connect(what, match) {
  const { url, webSocketDebuggerUrl } = await until(what, async () => (await (await fetch("http://127.0.0.1:9222/json")).json()).find(match));
  const socket = new WebSocket(webSocketDebuggerUrl);
  await new Promise((done, fail) => ((socket.onopen = done), (socket.onerror = fail)));
  let id = 0;
  const call = (method, params = {}) =>
    new Promise((done) => {
      const mine = ++id;
      const on = ({ data }) => {
        const message = JSON.parse(data);
        if (message.id !== mine) return;
        socket.removeEventListener("message", on);
        done(message.result);
      };
      socket.addEventListener("message", on);
      socket.send(JSON.stringify({ id: mine, method, params }));
    });
  const evaluate = async (expression) => (await call("Runtime.evaluate", { expression, awaitPromise: true })).result.value;
  return { url, call, evaluate };
}
const { url, call, evaluate } = await connect("앱 화면 열기", (t) => t.type === "page");
try {
  await until("평면도에 shop.dbml", () => evaluate(`[...document.querySelectorAll(".card")].some((c) => c.innerText.includes("shop.dbml"))`));
  await evaluate(`[...document.querySelectorAll(".card")].find((c) => c.innerText.includes("shop.dbml")).click()`);
  await until("ERD에 users 표", () => evaluate(`!!document.querySelector(".react-flow__node")`));
  // CSP가 새 버전 확인을 막으면 fetch가 던진다. 응답 번호는 보지 않는다(릴리스가 없으면 404다)
  const status = await evaluate(`fetch("https://api.github.com/repos/YouSangSon/Daedalus/releases/latest").then((r) => r.status, String)`);
  console.log("새 버전 확인 응답:", status);
  if (typeof status !== "number") throw new Error("새 버전 확인이 막혔습니다");
} finally {
  console.log(url, "\n", await evaluate("document.body.innerText"));
  writeFileSync("smoke.png", Buffer.from((await call("Page.captureScreenshot")).data, "base64"));
}
// 앱에서 고른 밝기가 WebView2까지 가는지. 아래에서 밝기를 흉내 내기 전에 본다
for (const [name, dark] of [["어둡게", true], ["밝게", false]]) {
  await evaluate(`document.querySelector(".workspace").click()`);
  await until(`${name} 고르기`, () => evaluate(`(() => {
    const item = [...document.querySelectorAll("[role=menuitemradio]")].find((b) => b.textContent.trim() === "${name}");
    item?.click();
    return !!item;
  })()`));
  await until(`${name} 적용`, () => evaluate(`matchMedia("(prefers-color-scheme: dark)").matches === ${dark}`));
}
console.log("밝기 고르기 확인");

const pick = async (name) => {
  await evaluate(`document.querySelector(".workspace").click()`);
  await until(`${name} 메뉴`, () => evaluate(`(() => {
    const item = [...document.querySelectorAll("[role=menuitem]")].find((b) => b.textContent.trim() === "${name}");
    item?.click();
    return !!item;
  })()`));
};
// 앱이 보여 준 경로의 MCP 서버를 저장소 밖에서 실행한다(DESIGN 40)
await pick("코딩 에이전트 연결");
const server = await until("MCP 경로", () => evaluate(`/node "(.+)"/.exec(document.querySelector(".mcp code")?.textContent)?.[1]`));
await evaluate(`document.querySelector(".mcp .modal-actions button").click()`);
const ask = (id, name, args) => JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
const input = [ask(1, "list_documents", {}), ask(2, "export_sql", { path: "shop.dbml", dialect: "postgres" })].join("\n");
const answers = execFileSync("node", [server], { cwd: process.env.SMOKE_WORKSPACE, input, encoding: "utf8" });
if (!answers.includes("shop.dbml") || !/CREATE TABLE/.test(answers)) throw new Error(`설치된 MCP 서버가 답하지 않습니다: ${answers}`);
console.log("설치된 MCP 확인:", server);

// SQL 변환 Worker가 WebView2에서 도는지. 작업 폴더가 Git 저장소가 아니라 다른 .dbml이 기준이 된다(DESIGN 41)
await evaluate(`[...document.querySelectorAll(".tab-panel:not([hidden]) button")].find((b) => b.title === "마이그레이션").click()`);
await until("마이그레이션 SQL", () => evaluate(`/CREATE TABLE/.test(document.querySelector(".migration-sql")?.textContent)`));
await evaluate(`[...document.querySelectorAll(".migration .modal-actions button")].at(-1).click()`);
console.log("SQL Worker 확인");

// draw.io 창 안의 스크립트가 앱 명령에 닿지 못하는지. WebView2는 앱의 시작 스크립트를 그 창에도 넣으므로 실제로 불러 본다(DESIGN 43)
const workspace = process.env.SMOKE_WORKSPACE;
const flow = `${workspace}/flow.drawio`;
const boxes = () => (readFileSync(flow, "utf8").match(/vertex="1"/g) ?? []).length;
writeFileSync(flow, `<mxfile><diagram id="a" name="a"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="가" vertex="1" parent="1"><mxGeometry width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>`);
await call("Page.reload"); // 새 파일을 목록에 넣는다
await until("flow.drawio 열기", () => evaluate(`(() => { const row = document.querySelector('[data-key="flow.drawio"]'); row?.click(); return !!row; })()`));
const drawio = await connect("draw.io 창", (t) => t.type === "iframe" && t.url.includes("/drawio/index.html"));
await until("draw.io에 도형", () => drawio.evaluate(`document.querySelector(".geDiagramContainer")?.textContent.includes("가")`));
const attack = (path) => `(async () => {
  const reached = [];
  for (const [from, app] of [["안", () => window.__TAURI_INTERNALS__], ["바깥", () => window.parent.__TAURI_INTERNALS__]]) {
    for (const [command, args] of [["list_docs", { maxDepth: 1 }], ["save_doc", { path: "${path}", text: "x", baseVersion: null }]]) {
      const answer = Promise.resolve().then(() => app().invoke(command, args));
      const late = new Promise((_, fail) => setTimeout(fail, 5000));
      await Promise.race([answer, late]).then(() => reached.push(from + " " + command), () => {});
    }
  }
  return reached.join(", ");
})()`;
// 같은 호출이 앱 화면에서는 되어야 아래의 실패가 뜻이 있다
if (!(await evaluate(attack("control.dbml"))) || !existsSync(`${workspace}/control.dbml`)) throw new Error("앱 화면에서도 명령을 부르지 못했습니다. 시험을 고치세요");
rmSync(`${workspace}/control.dbml`);
const reached = await drawio.evaluate(attack("pwned.dbml"));
// 답은 바깥 창으로만 갈 수 있어 파일이 생겼는지도 본다
if (reached || existsSync(`${workspace}/pwned.dbml`)) throw new Error(`draw.io 창에서 앱 명령이 불렸습니다: ${reached}`);
// 떼어 놓은 창에서 고친 것이 저장되는지. D는 네모를 넣는 키다
for (const type of ["keyDown", "keyUp"]) await call("Input.dispatchKeyEvent", { type, key: "d", code: "KeyD", windowsVirtualKeyCode: 68 });
await until("draw.io에서 고친 것 저장", async () => boxes() === 2);
console.log("draw.io 확인:", drawio.url.split("?")[0]);

await pick("의견 보내기");
await until("브라우저에 의견 양식", async () =>
  execFileSync("powershell", ["-NoProfile", "-Command", "(Get-CimInstance Win32_Process).CommandLine"], { encoding: "utf8", maxBuffer: 1e8 }).includes("issues/new?template=feedback.yml&version="),
);
console.log("의견 보내기 확인");

// 어두운 화면. 그 안에서 밝게 지정한 곳은 밝아야 ERD를 밝은 그림으로 내보낸다(DESIGN 37)
await call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
const papers = await evaluate(`["dark", "light"].map((scheme) => {
  const box = document.body.appendChild(document.createElement("div"));
  box.style.cssText = "color-scheme: " + scheme + "; background: var(--paper)";
  const color = getComputedStyle(box).backgroundColor;
  box.remove();
  return color;
}).concat(getComputedStyle(document.documentElement).backgroundColor).join(" ")`);
writeFileSync("smoke-dark.png", Buffer.from((await call("Page.captureScreenshot")).data, "base64"));
if (papers !== "rgb(20, 42, 72) rgb(255, 255, 255) rgb(20, 42, 72)") throw new Error(`어두운 화면의 색이 다릅니다: ${papers}`);
console.log("어두운 화면 확인");

// 화면을 남긴 뒤에 한다. 단축키가 끝없이 돌면 화면이 멈춰 응답하지 않는다(DESIGN 36)
const key = `new KeyboardEvent("keydown", { key: "Tab", code: "Tab", ctrlKey: true, cancelable: true })`;
const plan = await Promise.race([
  evaluate(`window.dispatchEvent(${key}); document.querySelector(".tab.active").innerText.includes("평면도")`),
  wait(10_000).then(() => "응답 없음"),
]);
if (plan !== true) throw new Error(`Ctrl+Tab으로 평면도에 가지 못했습니다: ${plan}`);
console.log("Ctrl+Tab 확인");
process.exit(0);
