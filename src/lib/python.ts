import fs from 'fs'
import path from 'path'

const DEFAULT_VENV_PYTHON = '/Users/dhruvrawat/Desktop/My Work/AI-Grader/ai_grader/venv/bin/python'

export function resolvePythonPath(): string {
  if (process.env.PYTHON_PATH && process.env.PYTHON_PATH.trim()) {
    return process.env.PYTHON_PATH.trim()
  }
  const localVenv = path.join(process.cwd(), '.venv', 'bin', 'python')
  if (fs.existsSync(localVenv)) {
    return localVenv
  }
  if (fs.existsSync(DEFAULT_VENV_PYTHON)) {
    return DEFAULT_VENV_PYTHON
  }
  return 'python3'
}
