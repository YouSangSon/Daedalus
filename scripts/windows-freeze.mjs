// 켜진 Windows 앱의 화면을 멈춘다. 그래도 창이 닫히는지 windows.yml이 확인한다(DESIGN 41).
const page = (await (await fetch("http://127.0.0.1:9222/json")).json()).find((t) => t.type === "page");
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((done, fail) => ((socket.onopen = done), (socket.onerror = fail)));
socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: "for (;;);" } }));
setTimeout(() => process.exit(0), 1000); // 답은 오지 않는다. 보낸 것이 닿을 시간만 준다
