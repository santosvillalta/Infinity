// app FALSO na porta 3000: responde com o método, a URI recebida, o tamanho do corpo e se chegou Authorization
import { createServer } from "node:http";

createServer((req, res) => {
  let n = 0;
  req.on("data", (d) => (n += d.length));
  req.on("end", () => { res.end(`app recebeu ${req.method} ${req.url} corpo=${n} auth=${req.headers.authorization ? "sim" : "nao"}`); });
}).listen(3000, "127.0.0.1");
