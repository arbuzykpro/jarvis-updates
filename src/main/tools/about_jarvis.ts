import { z } from 'zod'
import { lookUpSelf } from '../../shared/about'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'about_jarvis',
  description: 'Your own guide and changelog: how you work and what is new.',
  input: z.object({ question: z.string().min(1).max(300).describe('In English') }),
  limit: 7000,
  async run({ question }) { return lookUpSelf(question) }
})
