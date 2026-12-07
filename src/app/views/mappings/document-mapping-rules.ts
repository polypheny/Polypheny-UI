import {FormArray, FormControl, FormGroup} from '@angular/forms';
import {DocumentConstantValue, DocumentFieldRuleType, DocumentFieldRule, DocumentMappingDetail, DocumentMode, DocumentRules, MappingError} from './mapping.model';

export function parseDocumentPath(text: string): string[] | null {
    try {
        const trimmed = text.trim();
        const value = trimmed.startsWith('[') ? JSON.parse(trimmed) : trimmed.split('.').flatMap(part => {
            const match = /^([^\[\]]+)((?:\[\])*)$/.exec(part);
            return match && match[1] !== '*' ? [match[1], ...Array(match[2].length / 2).fill('*')] : [''];
        });
        return Array.isArray(value) && value.length > 0 && value.length <= 32
            && value[0] !== '*'
            && value.every(segment => typeof segment === 'string' && segment.length > 0 && segment.length <= 255
                && !segment.includes('\0') && !/^\d+$/.test(segment)) ? value : null;
    } catch {
        return null;
    }
}

export function formatDocumentPath(path: string[]): string {
    return path.every(segment => !/[.\[\]\s]/.test(segment))
        ? path.reduce((result, segment) => segment === '*' ? result + '[]' : result + (result ? '.' : '') + segment, '')
        : JSON.stringify(path);
}

function overlaps(left: string[], right: string[]): boolean {
    if (!left?.length || !right?.length) {
        return false;
    }
    for (let i = 0; i < Math.min(left.length, right.length); i++) {
        if (left[i] !== right[i]) {
            return left[i] === '*' || right[i] === '*';
        }
    }
    return true;
}

type DocumentConstantType = 'STRING' | 'NUMBER' | 'BOOLEAN' | 'NULL';
type DocumentDefaultType = DocumentConstantType | 'ERROR';

function constantType(value: DocumentConstantValue | undefined): DocumentConstantType | null {
    if (value === undefined) {
        return null;
    }
    if (value === null) {
        return 'NULL';
    }
    if (typeof value === 'number') {
        return 'NUMBER';
    }
    if (typeof value === 'boolean') {
        return 'BOOLEAN';
    }
    return 'STRING';
}

function fieldForm(rule?: DocumentFieldRule) {
    const form = new FormGroup({
        sourcePath: new FormControl(rule ? formatDocumentPath(rule.sourcePath) : '', {nonNullable: true}),
        type: new FormControl<DocumentFieldRuleType>(rule?.type ?? 'DOCUMENT_COPY_FIELD', {nonNullable: true}),
        targetPath: new FormControl(rule ? formatDocumentPath(rule.targetPath ?? []) : '', {nonNullable: true}),
        targetType: new FormControl<string | null>(rule?.targetType ?? null),
        precision: new FormControl<number | null>(rule?.precision ?? null),
        scale: new FormControl<number | null>(rule?.scale ?? null),
        valueType: new FormControl<DocumentConstantType | null>(constantType(rule?.value)),
        value: new FormControl<string | null>(rule?.value == null ? null : typeof rule.value === 'string' ? rule.value : JSON.stringify(rule.value)),
        defaultEnabled: new FormControl(rule?.errorAsDefault || rule?.defaultValue !== undefined, {nonNullable: true}),
        defaultType: new FormControl<DocumentDefaultType | null>(rule?.errorAsDefault ? 'ERROR' : constantType(rule?.defaultValue)),
        defaultValue: new FormControl<string | null>(rule?.defaultValue == null ? null
            : typeof rule.defaultValue === 'string' ? rule.defaultValue : JSON.stringify(rule.defaultValue))
    });
    let previousSource = form.controls.sourcePath.value;
    form.controls.sourcePath.valueChanges.subscribe(source => {
        const target = form.controls.targetPath.value;
        const previousPath = parseDocumentPath(previousSource);
        if (!['DOCUMENT_EXCLUDE_FIELD', 'DOCUMENT_CONSTANT'].includes(form.controls.type.value) && (!target.trim() || target.trim() === previousSource.trim()
            || previousPath && JSON.stringify(parseDocumentPath(target)) === JSON.stringify(previousPath))) {
            form.controls.targetPath.setValue(source, {emitEvent: false});
        }
        previousSource = source;
    });
    return form;
}

export class DocumentRulesEditor {
    private saved: string;
    private detail: DocumentMappingDetail;
    private validationErrors: Record<string, string> = {};
    readonly form = new FormGroup({
        mode: new FormControl<DocumentMode>('ENTIRE_DOCUMENT', {nonNullable: true}),
        includeEmptyDocuments: new FormControl(true, {nonNullable: true}),
        fields: new FormArray<ReturnType<typeof fieldForm>>([])
    }, {validators: () => {
        this.validationErrors = this.validateFields();
        return Object.keys(this.validationErrors).length ? {rules: true} : null;
    }});

    get mode(): DocumentMode {
        return this.form.controls.mode.value;
    }

    get fields() {
        return this.form.controls.fields;
    }

    get availableRules(): NonNullable<DocumentMappingDetail['availableRules']> {
        return this.detail?.availableRules ?? [];
    }

    get targetTypes(): string[] {
        return this.detail?.targetTypeOptions ?? ['BOOLEAN', 'INTEGER', 'BIGINT', 'DECIMAL', 'DOUBLE', 'VARCHAR', 'DATE', 'TIME', 'TIMESTAMP'];
    }

    usesValue(type: DocumentFieldRuleType): boolean {
        return type === 'DOCUMENT_CONSTANT';
    }

    supportsDefault(type: DocumentFieldRuleType): boolean {
        return type === 'DOCUMENT_COPY_FIELD' || type === 'DOCUMENT_CONVERT_FIELD';
    }

    parameters(type: string) {
        return this.detail?.typeParameters?.[type];
    }

    reset(detail: DocumentMappingDetail) {
        this.detail = detail;
        this.fields.clear({emitEvent: false});
        const rules = detail.documentRules ?? {mode: 'ENTIRE_DOCUMENT', fields: []};
        for (const field of rules.fields) {
            this.fields.push(fieldForm(field), {emitEvent: false});
        }
        this.form.controls.mode.setValue(rules.mode, {emitEvent: false});
        this.form.controls.includeEmptyDocuments.setValue(rules.includeEmptyDocuments ?? true, {emitEvent: false});
        this.form.markAsPristine();
        this.form.updateValueAndValidity({emitEvent: false});
        this.saved = JSON.stringify(this.value());
    }

    add() {
        this.fields.push(fieldForm());
    }

    remove(index: number) {
        this.fields.removeAt(index);
    }

    changeType(index: number) {
        const row = this.fields.at(index);
        row.patchValue({precision: null, scale: null});
    }

    changeRuleType(index: number) {
        const row = this.fields.at(index);
        row.reset({
            sourcePath: '',
            type: row.controls.type.value,
            targetPath: '',
            targetType: null,
            precision: null,
            scale: null,
            valueType: null,
            value: null,
            defaultEnabled: false,
            defaultType: null,
            defaultValue: null
        });
    }

    changeConstantType(index: number) {
        this.fields.at(index).controls.value.reset();
    }

    changeDefault(index: number) {
        this.fields.at(index).controls.defaultValue.markAsUntouched();
    }

    changeDefaultType(index: number) {
        this.fields.at(index).controls.defaultValue.reset();
    }

    value(): DocumentRules {
        return {mode: this.mode, ...(this.form.controls.includeEmptyDocuments.value ? {} : {includeEmptyDocuments: false}), fields: this.fields.getRawValue().map(row => {
            const exclude = row.type === 'DOCUMENT_EXCLUDE_FIELD';
            const convert = row.type === 'DOCUMENT_CONVERT_FIELD';
            const constant = row.type === 'DOCUMENT_CONSTANT';
            const sourcePath = constant ? [] : parseDocumentPath(row.sourcePath) ?? [];
            return {
                type: row.type,
                sourcePath,
                targetPath: exclude ? [] : parseDocumentPath(row.targetPath) ?? [],
                targetType: convert ? row.targetType : null,
                precision: !convert || !row.targetType ? null : row.precision,
                scale: !convert || row.targetType !== 'DECIMAL' ? null : row.scale,
                ...(this.usesValue(row.type) ? {value: this.constantValue(row.value, row.valueType)} : {}),
                ...(this.supportsDefault(row.type) && row.defaultEnabled
                    ? convert && row.defaultType === 'ERROR' ? {errorAsDefault: true}
                        : {defaultValue: this.constantValue(row.defaultValue, row.defaultType)} : {})
            };
        })};
    }


    get changed(): boolean {
        return this.saved != null && JSON.stringify(this.value()) !== this.saved;
    }

    private constantValue(value: string | null, type: DocumentDefaultType | null): DocumentConstantValue | undefined {
        if (type === null || type === 'ERROR') {
            return undefined;
        }
        if (type === 'NULL') {
            return null;
        }
        if (value === null || value === '') {
            return undefined;
        }
        if (type === 'STRING') {
            return value;
        }
        try {
            const parsed = JSON.parse(value);
            if (type === 'NUMBER') {
                return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : undefined;
            }
            return type === 'BOOLEAN' && typeof parsed === 'boolean' ? parsed : undefined;
        } catch {
            return undefined;
        }
    }

    private validateFields(): Record<string, string> {
        if (!this.form) {
            return {};
        }
        const errors: Record<string, string> = {};
        const rules = this.value().fields;
        if (rules.length + (this.mode === 'ENTIRE_DOCUMENT' ? 1 : 0) > 1000) {
            errors.rules = 'Specify at most 1000 document rules.';
        }
        rules.forEach((rule, i) => {
            const key = `rules.${i + (this.mode === 'ENTIRE_DOCUMENT' ? 1 : 0)}`;
            const paths = rule.type === 'DOCUMENT_CONSTANT' ? ['targetPath'] as const
                : rule.type === 'DOCUMENT_EXCLUDE_FIELD' ? ['sourcePath'] as const : ['sourcePath', 'targetPath'] as const;
            for (const path of paths) {
                if (!rule[path]?.length) {
                    errors[`${key}.${path}`] = 'Enter a valid field path';
                }
            }
            if (rule.targetPath.filter(segment => segment === '*').length > rule.sourcePath.filter(segment => segment === '*').length) {
                errors[`${key}.targetPath`] = 'A target cannot traverse more arrays than its source.';
            }
            if (rule.type === 'DOCUMENT_UNWIND_FIELD' && (rule.sourcePath.includes('*') || rule.targetPath.includes('*'))) {
                errors[`${key}.sourcePath`] = 'Unwind requires a field path without array traversal.';
            }
            if (!['DOCUMENT_COPY_FIELD', 'DOCUMENT_CONVERT_FIELD', 'DOCUMENT_EXCLUDE_FIELD', 'DOCUMENT_UNWIND_FIELD', 'DOCUMENT_CONSTANT'].includes(rule.type)) {
                errors[`${key}.type`] = 'Choose Copy, Convert, Exclude, Unwind or Constant.';
            } else if (this.mode === 'SELECTED_FIELDS' && rule.type === 'DOCUMENT_EXCLUDE_FIELD') {
                errors[`${key}.type`] = 'Exclude is only available in entire-document mode.';
            }
            const row = this.fields.at(i);
            if (this.usesValue(rule.type)) {
                if (!row.controls.valueType.value) {
                    errors[`${key}.valueType`] = 'Choose a type.';
                }
                if (rule.value === undefined && (row.controls.valueType.value || !row.controls.value.value)) {
                    errors[`${key}.value`] = !row.controls.value.value
                        ? 'Value is required.'
                        : 'Enter a valid value matching the selected type.';
                }
            }
            if (this.supportsDefault(rule.type) && row.controls.defaultEnabled.value) {
                if (!row.controls.defaultType.value) {
                    errors[`${key}.defaultType`] = 'Choose a type.';
                }
                if (row.controls.defaultType.value === 'ERROR' && rule.type !== 'DOCUMENT_CONVERT_FIELD') {
                    errors[`${key}.defaultType`] = 'Only Convert can return the conversion error.';
                }
                if (!rule.errorAsDefault && rule.defaultValue === undefined && (row.controls.defaultType.value || !row.controls.defaultValue.value)) {
                    errors[`${key}.defaultValue`] = !row.controls.defaultValue.value
                        ? 'Value is required.'
                        : 'Enter a valid value matching the selected type.';
                }
            }
            if (rule.type === 'DOCUMENT_CONVERT_FIELD' && !rule.targetType) {
                errors[`${key}.targetType`] = 'Choose a target type for Convert.';
            }
            if (rule.targetType && !this.targetTypes.includes(rule.targetType)) {
                errors[`${key}.targetType`] = 'Choose a supported scalar target type.';
            }
            const parameters = this.parameters(rule.targetType);
            if (rule.precision != null && (!Number.isInteger(rule.precision) || !parameters
                || rule.precision < parameters.minPrecision || (parameters.maxPrecision != null && rule.precision > parameters.maxPrecision))) {
                errors[`${key}.precision`] = 'Enter a valid precision or length.';
            }
            if (rule.scale != null && (!Number.isInteger(rule.scale) || rule.scale < 0
                || rule.scale > (rule.precision ?? parameters?.defaultPrecision ?? 19)
                || (parameters?.maxScale != null && rule.scale > parameters.maxScale))) {
                errors[`${key}.scale`] = 'Enter a decimal scale between zero and the precision.';
            }
            rules.slice(0, i).forEach(other => {
                if (rule.type === 'DOCUMENT_UNWIND_FIELD' && other.type === 'DOCUMENT_UNWIND_FIELD'
                    && JSON.stringify(rule.sourcePath) !== JSON.stringify(other.sourcePath)
                    && overlaps(rule.sourcePath, other.sourcePath)) {
                    errors[key + '.sourcePath'] = 'Expansion paths must not overlap another expansion path.';
                }
                if (overlaps(rule.targetPath, other.targetPath)) {
                    errors[`${key}.targetPath`] = 'Target paths must not overlap another field rule’s target.';
                }
            });
        });
        return errors;
    }

    error(index: number, field: string, server?: MappingError): string | null {
        const key = index < 0 ? 'rules' : `rules.${index + (this.mode === 'ENTIRE_DOCUMENT' ? 1 : 0)}${field ? '.' + field : ''}`;
        return server?.fieldErrors?.[key] ?? this.validationErrors[key] ?? null;
    }

    visibleError(index: number, field: string, server?: MappingError): string | null {
        const row = this.fields.at(index);
        if ((!this.usesValue(row.controls.type.value) && field !== 'defaultValue') || row.get(field)?.touched) {
            return this.error(index, field, server);
        }
        const key = `rules.${index + (this.mode === 'ENTIRE_DOCUMENT' ? 1 : 0)}.${field}`;
        return server?.fieldErrors?.[key] ?? null;
    }
}

export function clearDocumentRuleErrors(error: MappingError): MappingError {
    if (!error?.fieldErrors || error.code === 'REVISION') {
        return error;
    }
    const fieldErrors = Object.fromEntries(Object.entries(error.fieldErrors).filter(([key]) => key !== 'rules' && !key.startsWith('rules.')));
    return Object.keys(fieldErrors).length === Object.keys(error.fieldErrors).length ? error
        : Object.keys(fieldErrors).length ? {...error, fieldErrors} : null;
}
