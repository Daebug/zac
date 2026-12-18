const path = require('path')
const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)
config.resolver.sourceExts.push('sql')
// ZAC Desktop (Electron) lives in desktop/ with its own node_modules; the phone bundle never uses it
const desktopDir = path.join(__dirname, 'desktop').replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')
config.resolver.blockList = [...[config.resolver.blockList].flat().filter(Boolean), new RegExp(`^${desktopDir}([\\\\/]|$)`)]

module.exports = config
