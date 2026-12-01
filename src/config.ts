import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

export interface Config {
  apiKey?: string
  /** Saved when you log in with --base-url (e.g. a local API). */
  baseUrl?: string
}

/**
 * Where the key is kept: $SOCIALMCP_CONFIG_DIR, else %APPDATA%\socialmcp on Windows, else
 * $XDG_CONFIG_HOME/socialmcp or ~/.config/socialmcp (macOS too, like gh).
 */
export function configDir(): string {
  const env = process.env
  if (env.SOCIALMCP_CONFIG_DIR) return env.SOCIALMCP_CONFIG_DIR
  if (process.platform === 'win32') return join(env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'socialmcp')
  return join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'socialmcp')
}

export const configPath = (): string => join(configDir(), 'config.json')

export async function readConfig(): Promise<Config> {
  try {
    const parsed = JSON.parse(await readFile(configPath(), 'utf8'))
    return parsed && typeof parsed === 'object' ? (parsed as Config) : {}
  } catch {
    return {}
  }
}

/** Write the config readable by you alone (0600, in a 0700 folder), replacing it in one step. */
export async function writeConfig(config: Config): Promise<string> {
  const dir = configDir()
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const file = configPath()
  const tmp = `${file}.${process.pid}.tmp`
  await writeFile(tmp, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 })
  await chmod(tmp, 0o600)
  await rename(tmp, file)
  return file
}

/** Remove the saved key. Returns false when there was none. */
export async function clearConfig(): Promise<boolean> {
  const config = await readConfig()
  if (!config.apiKey) return false
  await rm(configPath(), { force: true })
  return true
}
