import type { SupportedLanguage } from "./language.js";

export const TAG_QUERIES: Record<SupportedLanguage, string> = {
  python: `
    (function_definition name: (identifier) @name) @definition.function
    (class_definition name: (identifier) @name) @definition.class
    (call function: (identifier) @callee) @reference.call
    (call function: (attribute attribute: (identifier) @callee)) @reference.call
  `,
  typescript: `
    (function_declaration name: (identifier) @name) @definition.function
    (class_declaration name: (type_identifier) @name) @definition.class
    (method_definition name: (property_identifier) @name) @definition.method
    (interface_declaration name: (type_identifier) @name) @definition.interface
    (call_expression function: (identifier) @callee) @reference.call
    (call_expression function: (member_expression property: (property_identifier) @callee)) @reference.call
  `,
  tsx: `
    (function_declaration name: (identifier) @name) @definition.function
    (class_declaration name: (type_identifier) @name) @definition.class
    (method_definition name: (property_identifier) @name) @definition.method
    (interface_declaration name: (type_identifier) @name) @definition.interface
    (call_expression function: (identifier) @callee) @reference.call
    (call_expression function: (member_expression property: (property_identifier) @callee)) @reference.call
  `,
  javascript: `
    (function_declaration name: (identifier) @name) @definition.function
    (class_declaration name: (identifier) @name) @definition.class
    (method_definition name: (property_identifier) @name) @definition.method
    (call_expression function: (identifier) @callee) @reference.call
    (call_expression function: (member_expression property: (property_identifier) @callee)) @reference.call
  `,
  go: `
    (function_declaration name: (identifier) @name) @definition.function
    (method_declaration name: (field_identifier) @name) @definition.method
    (type_declaration (type_spec name: (type_identifier) @name)) @definition.type
    (call_expression function: (identifier) @callee) @reference.call
    (call_expression function: (selector_expression field: (field_identifier) @callee)) @reference.call
  `,
};
