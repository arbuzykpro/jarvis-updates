import { z } from 'zod'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'list_workflows',
  description: 'The saved workflows with their steps. To run one, carry out its steps in order.',
  input: z.object({}),
  async run(_, { data }) { return data.workflows.get().map(({ name, steps }) => ({ name, steps })) }
})
