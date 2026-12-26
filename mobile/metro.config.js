// Metro config — only needed for the laptop browser (localhost) build.
// expo-sqlite runs in the browser via WebAssembly + SharedArrayBuffer, which
// needs (1) .wasm treated as an asset and (2) the two cross-origin isolation
// headers below on every dev-server response. Phone (Expo Go) builds ignore
// both. Per the expo-sqlite docs' "Web setup" section.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

config.resolver.assetExts.push('wasm');

config.server.enhanceMiddleware = (middleware) => {
  return (req, res, next) => {
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    middleware(req, res, next);
  };
};

module.exports = config;
