import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)

export function command(cwd: string, inherited: NodeJS.ProcessEnv, timeout = 180000) {
  const env = { ...inherited }
  for (const name of [
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_COMMON_DIR',
    'GIT_INDEX_FILE',
    'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  ])
    delete env[name]
  return async (bin: string, args: string[]) =>
    (
      await exec(bin, args, {
        cwd,
        env: {
          ...env,
          GIT_TERMINAL_PROMPT: '0',
          GH_PROMPT_DISABLED: '1',
          GIT_LITERAL_PATHSPECS: '1',
          GIT_LFS_SKIP_SMUDGE: '1',
          GIT_OPTIONAL_LOCKS: '0',
        },
        timeout,
        maxBuffer: 32 * 1024 * 1024,
      })
    ).stdout
}
