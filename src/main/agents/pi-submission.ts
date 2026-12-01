import { stepSchema } from '../../shared/walkthrough'

export const submissionTool = 'submit_walkthrough'
export const submissionSchema = stepSchema.required({ kind: true })
export const submissionInstructions = {
  overview: 'Deliver the requested overview JSON as arguments to submit_walkthrough.',
  step: 'Deliver the requested step JSON as arguments to submit_walkthrough.',
} as const
