import { z } from 'zod'
import { sayFindings } from '../doctor'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'pc_doctor',
  description: 'Find out why the computer is slow, and offer to fix it with buttons on the screen.',
  input: z.object({}),
  async run(_input, { host }) {
    if (!host?.doctor) throw new Error('That works on Windows only.')
    const findings = await host.doctor()
    return { findings, said: sayFindings(findings) }
  }
})
