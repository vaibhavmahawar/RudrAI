import { buildApp } from "./app.js";
import { loadEnv } from "./config/env.js";
import { HttpGitHubClient } from "./lib/github.js";

const env = loadEnv();
const app = buildApp(env, { github: new HttpGitHubClient() });

app
  .listen({ port: env.API_GATEWAY_PORT, host: "0.0.0.0" })
  .then((address) => {
    // eslint-disable-next-line no-console
    console.log(JSON.stringify({ msg: "api-gateway listening", address }));
  })
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error(err);
    process.exit(1);
  });
