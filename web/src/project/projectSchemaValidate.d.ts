// Types of the generated validator (scripts/project-schema.mjs).
export interface SchemaError { instancePath: string; message?: string }
type Validate = ((data: unknown) => boolean) & { errors: SchemaError[] | null };
export const validate: Validate;
export default validate;
