import { runApp } from "@hypr/desktop/main/index.ts";
import pkg from "../package.json";
import { copyApp } from "./app.ts";

runApp(copyApp, { repo: pkg.repository, version: pkg.version, homepage: pkg.homepage });
