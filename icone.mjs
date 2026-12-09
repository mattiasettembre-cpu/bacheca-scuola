// Disegna le icone PNG dell'app (eseguito da GitHub prima di pubblicare).
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

const crcT = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const blocco = (tipo, dati) => {
  const t = Buffer.concat([Buffer.from(tipo), dati]);
  const len = Buffer.alloc(4); len.writeUInt32BE(dati.length);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(t));
  return Buffer.concat([len, t, c]);
};

function icona(s) {
  const u = s / 100;
  const px = Buffer.alloc(s * s * 3);
  const colora = (x, y, [r, g, b]) => { const i = (y * s + x) * 3; px[i] = r; px[i + 1] = g; px[i + 2] = b; };
  const blu = [31, 59, 92], carta = [255, 253, 248], grigio = [200, 196, 186];
  const punti = [[180, 58, 47], [138, 90, 0], [47, 111, 159]];
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const X = x / u, Y = y / u;
    let c = blu;
    if (X >= 26 && X < 74 && Y >= 20 && Y < 80) c = carta;
    for (let i = 0; i < 3; i++) {
      const y0 = 32 + i * 15;
      if ((X - 36.5) ** 2 + (Y - y0 - 3.5) ** 2 <= 3.5 ** 2) c = punti[i];
      if (X >= 44 && X < 67 && Y >= y0 + 2 && Y < y0 + 5) c = grigio;
    }
    colora(x, y, c);
  }
  const righe = Buffer.alloc(s * (s * 3 + 1));
  for (let y = 0; y < s; y++) px.copy(righe, y * (s * 3 + 1) + 1, y * s * 3, (y + 1) * s * 3);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(s, 0); ihdr.writeUInt32BE(s, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    blocco("IHDR", ihdr), blocco("IDAT", deflateSync(righe)), blocco("IEND", Buffer.alloc(0)),
  ]);
}

mkdirSync(new URL("./docs/icone/", import.meta.url), { recursive: true });
for (const s of [180, 192, 512]) writeFileSync(new URL(`./docs/icone/icona-${s}.png`, import.meta.url), icona(s));
console.log("Icone create");
