import { main } from "./check.js";

main().catch((err: Error) => {
  console.error(err);
  process.exit(2);
});
