import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
const read = (path) =>
  readFileSync(resolve("dist", path.replace(/^\//, "")), "utf8");
const image = "public/mark.png";
const data = (path, type) =>
  "data:" + type + ";base64," + readFileSync(path).toString("base64");
let page = read("index.html");
page = page
  .replace(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/, (_, src) => {
    const css = read(src).replace(/\/Inter-(Regular|SemiBold)\.ttf/g, (_, w) =>
      data("public/Inter-" + w + ".ttf", "font/ttf"),
    );
    return "<style>" + css + "</style>";
  })
  .replace('href="/mark.png"', 'href="' + data(image, "image/png") + '"');
page = page.replace(/<script[^>]*src="([^"]+)"[^>]*><\/script>/, (_, src) => {
  const js = read(src)
    .replaceAll("/mark.png", data(image, "image/png"))
    .replace(/<\/script/gi, "<\\/script");
  return '<script type="module">' + js + "</script>";
});
writeFileSync("DiscordAsistan.html", page);
