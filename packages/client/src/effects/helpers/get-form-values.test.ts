import { FormFieldType } from '@devvit/protos/json/devvit/ui/form_builder/v1alpha/type.js';
import type { FormFieldValue } from '@devvit/protos/json/devvit/ui/form_builder/v1alpha/value.js';
import { type FormValues, type JsonObject } from '@devvit/shared';
import { describe, expect, it } from 'vitest';

import { getFormValues } from './get-form-values.js';

describe('getFormValues', () => {
  it('should transform results into FormValues', () => {
    const results: { [key: string]: FormFieldValue } = {
      field1: { fieldType: FormFieldType.STRING, stringValue: 'value1' },
      field2: { fieldType: FormFieldType.NUMBER, numberValue: 123 },
      field3: { fieldType: FormFieldType.BOOLEAN, boolValue: false },
      field4: {
        fieldType: FormFieldType.SELECTION,
        selectionValue: { values: ['c', 'd'] },
      },
      field5: { fieldType: FormFieldType.IMAGE, stringValue: 'img_url' },
      field6: { fieldType: FormFieldType.PARAGRAPH, stringValue: 'para text' },
    };

    const expected: FormValues<JsonObject> = {
      field1: 'value1',
      field2: 123,
      field3: false,
      field4: ['c', 'd'],
      field5: 'img_url',
      field6: 'para text',
    };

    expect(getFormValues(results)).toEqual(expected);
  });

  it('preserves submitted strings when protobuf JSON omits the field type', () => {
    // Protobuf JSON can omit STRING because it is the default enum value.
    const results: Record<string, FormFieldValue> = JSON.parse(`{
      "text": { "stringValue": "value" },
      "emptyText": { "stringValue": "" },
      "missingValue": {}
    }`);

    expect(getFormValues(results)).toStrictEqual({ text: 'value', emptyText: '' });
  });

  it('should filter out fields with undefined flattened values', () => {
    const results: { [key: string]: FormFieldValue } = {
      field1: { fieldType: FormFieldType.STRING, stringValue: 'value1' },
      field_unknown: { fieldType: 99 as FormFieldType, stringValue: 'ignored' },
    };

    const expected: FormValues<JsonObject> = {
      field1: 'value1',
    };

    expect(getFormValues(results)).toEqual(expected);
  });

  it('should handle empty results object', () => {
    const results: { [key: string]: FormFieldValue } = {};
    const expected: FormValues<JsonObject> = {};
    expect(getFormValues(results)).toEqual(expected);
  });
});
