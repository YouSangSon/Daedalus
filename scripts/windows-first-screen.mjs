// 켜진 Windows 앱에 시험 문서가 보이는지만 본다. 되돌린 이전 버전에도 같은 것을 물으려고 windows-smoke.mjs와 따로 둔다.
async function screen() {
  const page = (await (await fetch("http://127.0.0.1:9222/json")).json()).find((t) => t.type === "page");
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done, fail) => ((socket.onopen = done), (socket.onerror = fail)));
  const answer = new Promise((done, fail) => ((socket.onmessage = ({ data }) => done(JSON.parse(data).result.result.value)), (socket.onclose = fail)));
  socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: "document.body.innerText" } }));
  return answer;
}
for (let i = 0; i < 60; i++) {
  const text = await screen().catch(() => "");
  if (text.includes("shop.dbml")) {
    console.log(text);
    process.exit(0);
  }
  await new Promise((done) => setTimeout(done, 1000));
}
throw new Error("60초 안에 시험 문서가 보이지 않습니다");
