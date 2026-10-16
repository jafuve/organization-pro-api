import { buildApp } from "./app.js";
import { loadEnvironment } from "./config/env.js";
import { initializeDatabasePool } from "./db/pool.js";

const environment = loadEnvironment();
initializeDatabasePool(environment);

buildApp(environment).listen(environment.PORT, () => {
  console.info(`Kronely API listening on port ${environment.PORT}`);
});
