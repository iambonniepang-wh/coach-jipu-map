import { buildAll } from "./pipeline.ts";

const offline = process.argv.includes("--offline");

buildAll({ offline })
  .then((summary) => {
    console.log("建置完成：", JSON.stringify(summary, null, 2));
  })
  .catch((err) => {
    console.error("資料管線失敗：", err);
    process.exit(1);
  });
