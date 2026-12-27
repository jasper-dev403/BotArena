// Optional practice only. The opaque frame owns the blob worker and receives
// the program through a private port. Never interpolate source into HTML.
export function fastFile() {
  const frame = document.createElement("iframe");
  frame.hidden = true;
  frame.sandbox.add("allow-scripts");
  frame.referrerPolicy = "no-referrer";
  const { port1, port2 } = new MessageChannel();
  const bootstrap = String.raw`
 "use strict";
 const send=postMessage.bind(self);
 for(const key of ["Worker","SharedWorker","BroadcastChannel","WebTransport","WebSocket","fetch","XMLHttpRequest","importScripts","indexedDB","caches","EventSource","RTCPeerConnection","Date","performance","crypto","postMessage","close"]){
  Object.defineProperty(self,key,{value:undefined,writable:false,configurable:false});
 }
 delete Math.random;
 self.onmessage=({data})=>{
   try{
    const result=choose(data);
    send(result==="left"||result==="right"||result==="up"||result==="down"?result:"invalid");
   }catch{send("runtime")}
 };
 function choose(viewInput){
 `;
  frame.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'">
 <script>
 "use strict";
 addEventListener("message",e=>{
  if(e.source!==parent||!e.ports[0])return;
  const port=e.ports[0];
  let worker;
  port.onmessage=({data})=>{
    try{
      if(data===null){worker?.terminate();port.close();return}
      if(!worker){
       const url=URL.createObjectURL(new Blob([e.data,data.source,"\\n;return decide(viewInput);\\n}"],{type:"text/javascript"}));
       worker=new Worker(url);
       worker.onerror=ev=>{ev.preventDefault();port.postMessage("compile")};
       worker.onmessage=({data})=>port.postMessage(["up","down","left","right","invalid","runtime"].includes(data)?data:"invalid");
       URL.revokeObjectURL(url);
      }
      worker.postMessage(data.view);
    }catch{port.postMessage("worker")}
  };
 },{once:true});
 </script>`;
  frame.onload = () =>
    frame.contentWindow?.postMessage(bootstrap, "*", [port2]);
  document.body.append(frame);
  return {
    postMessage: (data: unknown) => port1.postMessage(data),
    set onmessage(handler: (e: MessageEvent) => void) {
      port1.onmessage = handler;
    },
    set onerror(handler: () => void) {
      port1.onmessageerror = handler;
    },
    terminate() {
      port1.postMessage(null);
      port1.close();
      setTimeout(() => frame.remove(), 25);
    },
  };
}
