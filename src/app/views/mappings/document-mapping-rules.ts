import {FormArray, FormControl, FormGroup} from '@angular/forms';
import {DocumentConstantValue, DocumentFieldRuleType, DocumentFieldRule, DocumentMappingDetail, DocumentMode, DocumentRules, MappingError} from './mapping.model';

export function parseDocumentPath(text: string): string[] | null {
    try {
        const value = text.trim().startsWith('[') ? JSON.parse(text) : text.trim().split('.');
        return Array.isArray(value) && value.length > 0 && value.length <= 32
            && value.every(segment => typeof segment === 'string' && segment.length > 0 && segment.length <= 255
                && !segment.includes('\0') && segment !== '*' && !/^\d+$/.test(segment)) ? value : null;
    } catch {
        return null;
    }
}

export function formatDocumentPath(path: string[]): string {
    return path.every(segment => !/[.\[\]\s]/.test(segment)) ? path.join('.') : JSON.stringify(path);
}

function overlaps(left: string[], right: string[]): boolean {
    return !!left?.length && !!right?.length && left.slice(0, Math.min(left.length, right.length))
        .every((segment, i) => segment === right[i]);
}

type DocumentConstantType = 'STRING' | 'NUMBER' | 'BOOLEAN' | 'NULL';

function constantType(value: DocumentConstantValue | undefined): DocumentConstantType {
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
        valueType: new FormControl<DocumentConstantType>(constantType(rule?.value), {nonNullable: true}),
        value: new FormControl<string | null>(rule?.value == null ? null : typeof rule.value === 'string' ? rule.value : JSON.stringify(rule.value))
    });
    let previousSource = form.controls.sourcePath.value;
    form.controls.sourcePath.valueChanges.subscribe(source => {
        const target = form.controls.targetPath.value;
        const previousPath = parseDocumentPath(previousSource);
        if (!['DOCUMENT_EXCLUDE_FIELD', 'DOCUMENT_SET_CONSTANT'].includes(form.controls.type.value) && (!target.trim() || target.trim() === previousSource.trim()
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

    get targetTypes(): string[] {
        return this.detail?.targetTypeOptions ?? ['BOOLEAN', 'INTEGER', 'BIGINT', 'DECIMAL', 'DOUBLE', 'VARCHAR', 'DATE', 'TIME', 'TIMESTAMP'];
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
        if (row.controls.type.value === 'DOCUMENT_SET_CONSTANT') {
            row.controls.targetPath.markAsUntouched();
            row.controls.value.markAsUntouched();
        }
        if (!['DOCUMENT_EXCLUDE_FIELD', 'DOCUMENT_SET_CONSTANT'].includes(row.controls.type.value) && !row.controls.targetPath.value.trim()) {
            row.controls.targetPath.setValue(row.controls.sourcePath.value);
        }
        if (this.fields.at(index).controls.type.value !== 'DOCUMENT_CONVERT_FIELD') {
            this.fields.at(index).patchValue({targetType: null, precision: null, scale: null});
        }
    }

    changeConstantType(index: number) {
        this.fields.at(index).controls.value.reset();
    }

    value(): DocumentRules {
        return {mode: this.mode, fields: this.fields.getRawValue().map(row => {
            const exclude = row.type === 'DOCUMENT_EXCLUDE_FIELD';
            const convert = row.type === 'DOCUMENT_CONVERT_FIELD';
            const constant = row.type === 'DOCUMENT_SET_CONSTANT';
            const sourcePath = constant ? [] : parseDocumentPath(row.sourcePath) ?? [];
            return {
                type: row.type,
                sourcePath,
                targetPath: exclude ? [] : parseDocumentPath(row.targetPath) ?? [],
                targetType: convert ? row.targetType : null,
                precision: !convert || !row.targetType ? null : row.precision,
                scale: !convert || row.targetType !== 'DECIMAL' ? null : row.scale,
                ...(constant ? {value: this.constantValue(row.value, row.valueType)} : {})
            };
        })};
    }


    get changed(): boolean {
        return this.saved != null && JSON.stringify(this.value()) !== this.saved;
    }

    private constantValue(value: string | null, type: DocumentConstantType): DocumentConstantValue | undefined {
        if (type === 'NULL') {
            return null;
        }
        if (value === null) {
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
            const paths = rule.type === 'DOCUMENT_SET_CONSTANT' ? ['targetPath'] as const
                : rule.type === 'DOCUMENT_EXCLUDE_FIELD' ? ['sourcePath'] as const : ['sourcePath', 'targetPath'] as const;
            for (const path of paths) {
                if (!rule[path]?.length) {
                    errors[`${key}.${path}`] = 'Enter a valid field path';
                }
            }
            if (!['DOCUMENT_COPY_FIELD', 'DOCUMENT_CONVERT_FIELD', 'DOCUMENT_EXCLUDE_FIELD', 'DOCUMENT_UNWIND_FIELD', 'DOCUMENT_SET_CONSTANT'].includes(rule.type)) {
                errors[`${key}.type`] = 'Choose Copy, Convert, Exclude, Unwind or Set constant.';
            } else if (this.mode === 'SELECTED_FIELDS' && rule.type === 'DOCUMENT_EXCLUDE_FIELD') {
                errors[`${key}.type`] = 'Exclude is only available in entire-document mode.';
            }
            if (rule.type === 'DOCUMENT_SET_CONSTANT' && rule.value === undefined) {
                errors[`${key}.value`] = this.fields.at(i).controls.value.value === null
                    ? 'Value is required.'
                    : 'Enter a valid value matching the selected type.';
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
        if (row.controls.type.value !== 'DOCUMENT_SET_CONSTANT' || row.get(field)?.touched) {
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
