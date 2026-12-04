// Låter Metro bunta det delade paketet @ufa/core (packages/core) och serverns API (apps/server/src,
// för inbyggt läge) utanför appmappen.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const coreRoot = path.resolve(projectRoot, '../../packages/core');
const serverSrc = path.resolve(projectRoot, '../server/src');
const config = getDefaultConfig(projectRoot);
config.watchFolders = [...(config.watchFolders ?? []), coreRoot, serverSrc];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules')];

const resolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, name, platform) => {
  const next = resolve ?? context.resolveRequest;
  // Serverkoden läser redaktionella TV-filer från disk; det används aldrig i appen.
  if (name.startsWith('node:')) return { type: 'empty' };
  // AI-analytikern kräver en API-nyckel och körs bara på servern; i appen finns ingen.
  if (name === '@anthropic-ai/sdk') return { type: 'empty' };
  // Serverkoden importerar TypeScript-filer med .js-ändelse (ESM-stil).
  if (name.startsWith('.') && name.endsWith('.js') && context.originModulePath.startsWith(serverSrc)) {
    return next(context, name.slice(0, -3), platform);
  }
  return next(context, name, platform);
};
module.exports = config;
