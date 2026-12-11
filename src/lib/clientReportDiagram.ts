// Draws the "observation to corrective actions" picture for the client report as a PNG.
// Browser only: it uses a canvas. The PDF and the Word file both place the same picture.
import type { ClientReportModel } from "./clientReport";

export type DiagramImage = { dataUrl: string; width: number; height: number };

const SCALE = 3;
const WIDTH = 640;
const NODE_H = 44;
const GAP = 10;

const colours = {
  obs: "#F93822",
  closedFill: "#E4F1E8", closedInk: "#1E6B3A", closedSub: "#1E6B3A",
  openFill: "#FFF1CC", openInk: "#8A5A00", openSub: "#8A5A00",
  progFill: "#EEF7F8", progInk: "#005670", progSub: "#53565A",
};

function fit(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}...`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}...`;
}

export function renderLinkDiagram(model: ClientReportModel): DiagramImage | null {
  if (typeof document === "undefined" || !model.actions.length) return null;
  const count = model.actions.length;
  const height = Math.max(count * NODE_H + (count - 1) * GAP, 90) + 4;
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * SCALE;
  canvas.height = height * SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, WIDTH, height);
  const font = (weight: number, size: number) => `${weight} ${size}px Helvetica, Arial, sans-serif`;

  // Observation box on the left, centred on the stack of actions.
  const obsH = 86;
  const obsY = (height - obsH) / 2;
  const obsX = 2;
  const obsW = 146;
  const nodeX = 270;
  const nodeW = WIDTH - nodeX - 2;

  model.actions.forEach((row, index) => {
    const y = 2 + index * (NODE_H + GAP);
    const toneInk = row.closed ? colours.closedInk : row.status === "In Progress" ? colours.progInk : colours.openInk;
    ctx.strokeStyle = toneInk;
    ctx.lineWidth = 2.2;
    ctx.setLineDash(row.closed ? [] : [6, 4]);
    ctx.beginPath();
    ctx.moveTo(obsX + obsW, height / 2);
    ctx.bezierCurveTo(obsX + obsW + 72, height / 2, nodeX - 70, y + NODE_H / 2, nodeX, y + NODE_H / 2);
    ctx.stroke();
  });
  ctx.setLineDash([]);

  ctx.fillStyle = colours.obs;
  ctx.beginPath();
  ctx.roundRect(obsX, obsY, obsW, obsH, 10);
  ctx.fill();
  ctx.fillStyle = "#FFFFFF";
  ctx.textAlign = "center";
  ctx.font = font(800, 16);
  ctx.fillText(model.reference, obsX + obsW / 2, obsY + 34);
  ctx.font = font(400, 11);
  ctx.fillText(fit(ctx, model.type, obsW - 16), obsX + obsW / 2, obsY + 54);
  ctx.fillText(fit(ctx, model.observedOn.split(",")[0], obsW - 16), obsX + obsW / 2, obsY + 70);

  ctx.textAlign = "left";
  model.actions.forEach((row, index) => {
    const y = 2 + index * (NODE_H + GAP);
    const fill = row.closed ? colours.closedFill : row.status === "In Progress" ? colours.progFill : colours.openFill;
    const ink = row.closed ? colours.closedInk : row.status === "In Progress" ? colours.progInk : colours.openInk;
    const sub = row.closed ? colours.closedSub : row.status === "In Progress" ? colours.progSub : colours.openSub;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(nodeX, y, nodeW, NODE_H, 7);
    ctx.fill();
    const label = row.status.toUpperCase();
    ctx.font = font(800, 11);
    const labelW = ctx.measureText(label).width;
    ctx.fillStyle = ink;
    ctx.textAlign = "right";
    ctx.fillText(label, nodeX + nodeW - 12, y + 27);
    ctx.textAlign = "left";
    ctx.font = font(800, 12);
    ctx.fillText(fit(ctx, `${row.reference} - ${row.title}`, nodeW - 36 - labelW), nodeX + 12, y + 19);
    ctx.fillStyle = sub;
    ctx.font = font(400, 10.5);
    ctx.fillText(fit(ctx, `${row.owner} - due ${row.dueDate}`, nodeW - 36 - labelW), nodeX + 12, y + 35);
  });

  return { dataUrl: canvas.toDataURL("image/png"), width: WIDTH, height };
}
