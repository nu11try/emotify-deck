import deckyPlugin from "@decky/rollup";

const config = deckyPlugin();
// Compile once with tsc. The preset's TypeScript watcher stays open on macOS.
config.input = "./.build/index.js";
config.plugins = config.plugins.filter(plugin => plugin.name !== "typescript");
config.output.sourcemap = false;
export default config;
