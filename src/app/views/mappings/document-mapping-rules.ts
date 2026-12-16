import {mappingScalarType, parseMappingScalar} from './mapping-scalar-value';
import {FormArray, FormControl, FormGroup} from '@angular/forms';
import {MappingScalarValue, DocumentFieldRuleType, DocumentFieldRule, DocumentMappingDetail, DocumentMode, DocumentRules, MappingError} from './mapping.model';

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
                && !segment.includes('\0') && !segment.includes('.') && !/^\d+$/.test(segment)) ? value : null;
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

function fieldForm(rule?: DocumentFieldRule) {
    const form = new FormGroup({
        sourcePath: new FormControl(rule ? formatDocumentPath(rule.sourcePath) : '', {nonNullable: true}),
        type: new FormControl<DocumentFieldRuleType>(rule?.type ?? 'DOCUMENT_COPY_FIELD', {nonNullable: true}),
        targetPath: new FormControl(rule ? formatDocumentPath(rule.targetPath ?? []) : '', {nonNullable: true}),
        targetType: new FormControl<string | null>(rule?.targetType ?? null),
        precision: new FormControl<number | null>(rule?.precision ?? null),
        scale: new FormControl<number | null>(rule?.scale ?? null),
        valueType: new FormControl<DocumentConstantType | null>(mappingScalarType(rule?.value)),
        value: new FormControl<string | null>(rule?.value == null ? null : typeof rule.value === 'string' ? rule.value : JSON.stringify(rule.value)),
        defaultEnabled: new FormControl(rule?.errorAsDefault || rule?.defaultValue !== undefined, {nonNullable: true}),
        defaultType: new FormControl<DocumentDefaultType | null>(rule?.errorAsDefault ? 'ERROR' : mappingScalarType(rule?.defaultValue)),
        defaultValue: new FormControl<string | null>(rule?.defaultValue == null ? null
            : typeof rule.defaultValue === 'string' ? rule.defaultValue : JSON.stringify(rule.defaultValue))
    });
    let previousSource = form.controls.sourcePath.value;
    form.controls.sourcePath.valueChanges.subscribe(source => {
        const target = form.controls.targetPath.value;
        const previousPath = parseDocumentPath(previousSource);
        const unwind = form.controls.type.value === 'DOCUMENT_UNWIND_FIELD';
        const previousTarget = previousPath;
        if (unwind && !target.trim() && previousSource.trim()) {
            previousSource = source;
            return;
        }
        if (!['DOCUMENT_EXCLUDE_FIELD', 'DOCUMENT_CONSTANT'].includes(form.controls.type.value) && (!target.trim() || target.trim() === previousSource.trim()
            || previousTarget && JSON.stringify(parseDocumentPath(target)) === JSON.stringify(previousTarget))) {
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

    targetTypes(type: DocumentFieldRuleType): string[] {
        return this.availableRules.find(rule => rule.type === type)?.supportedTargetTypes ?? [];
    }

    constantTypes(type: DocumentFieldRuleType) {
        return this.availableRules.find(rule => rule.type === type)?.supportedConstantTypes ?? [];
    }

    defaultTypes(type: DocumentFieldRuleType) {
        return this.availableRules.find(rule => rule.type === type)?.supportedDefaultTypes ?? [];
    }

    usesValue(type: DocumentFieldRuleType): boolean {
        return this.constantTypes(type).length > 0;
    }

    targetPathOptional(type: DocumentFieldRuleType): boolean {
        return this.availableRules.find(rule => rule.type === type)?.targetPathOptional ?? false;
    }

    private allowsChildOverrides(type: DocumentFieldRuleType): boolean {
        return this.availableRules.find(rule => rule.type === type)?.allowsChildOverrides ?? false;
    }

    supportsDefault(type: DocumentFieldRuleType): boolean {
        return this.defaultTypes(type).length > 0;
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
            const convert = this.targetTypes(row.type).length > 0;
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

    private constantValue(value: string | null, type: DocumentDefaultType | null): MappingScalarValue | undefined {
        return parseMappingScalar(value, type);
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
        let rootCount = 0;
        rules.forEach((rule, i) => {
            const key = `rules.${i + (this.mode === 'ENTIRE_DOCUMENT' ? 1 : 0)}`;
            const paths = rule.type === 'DOCUMENT_CONSTANT' ? ['targetPath'] as const
                : rule.type === 'DOCUMENT_EXCLUDE_FIELD' ? ['sourcePath'] as const : ['sourcePath', 'targetPath'] as const;
            for (const path of paths) {
                const emptyRoot = path === 'targetPath' && this.targetPathOptional(rule.type)
                    && !this.fields.at(i).controls.targetPath.value.trim();
                if (!rule[path]?.length && !emptyRoot) {
                    errors[`${key}.${path}`] = 'Enter a valid field path';
                }
            }
            if (this.targetPathOptional(rule.type) && !rule.targetPath.length && ++rootCount > 1) {
                errors[`${key}.targetPath`] = 'Only one empty Unwind target is allowed.';
            }
            if (rule.targetPath.filter(segment => segment === '*').length > rule.sourcePath.filter(segment => segment === '*').length) {
                errors[`${key}.targetPath`] = 'A target cannot traverse more arrays than its source.';
            }
            if (!this.availableRules.some(option => option.type === rule.type)) {
                errors[`${key}.type`] = 'Choose Copy, Convert, Exclude, Unwind or Constant.';
            } else if (this.mode === 'SELECTED_FIELDS' && rule.type === 'DOCUMENT_EXCLUDE_FIELD') {
                errors[`${key}.type`] = 'Exclude is only available in entire-document mode.';
            }
            const row = this.fields.at(i);
            if (this.usesValue(rule.type)) {
                if (!row.controls.valueType.value || !this.constantTypes(rule.type).includes(row.controls.valueType.value)) {
                    errors[`${key}.valueType`] = 'Choose a type.';
                }
                if (rule.value === undefined && (row.controls.valueType.value || !row.controls.value.value)) {
                    errors[`${key}.value`] = !row.controls.value.value
                        ? 'Value is required.'
                        : 'Enter a valid value matching the selected type.';
                }
            }
            if (this.supportsDefault(rule.type) && row.controls.defaultEnabled.value) {
                if (!row.controls.defaultType.value || !this.defaultTypes(rule.type).includes(row.controls.defaultType.value)) {
                    errors[`${key}.defaultType`] = 'Choose a type.';
                }
                if (row.controls.defaultType.value === 'ERROR' && !this.defaultTypes(rule.type).includes('ERROR')) {
                    errors[`${key}.defaultType`] = 'Only Convert can return the conversion error.';
                }
                if (!rule.errorAsDefault && rule.defaultValue === undefined && (row.controls.defaultType.value || !row.controls.defaultValue.value)) {
                    errors[`${key}.defaultValue`] = !row.controls.defaultValue.value
                        ? 'Value is required.'
                        : 'Enter a valid value matching the selected type.';
                }
            }
            if (this.targetTypes(rule.type).length && !rule.targetType) {
                errors[`${key}.targetType`] = 'Choose a target type for Convert.';
            }
            if (rule.targetType && !this.targetTypes(rule.type).includes(rule.targetType)) {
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
                const target = rule.targetPath.length ? rule.targetPath : this.targetPathOptional(rule.type) ? rule.sourcePath : [];
                const otherTarget = other.targetPath.length ? other.targetPath : this.targetPathOptional(other.type) ? other.sourcePath : [];
                const prefix = (parent: string[], child: string[]) => parent.length < child.length
                    && parent.every((segment, index) => segment === child[index]);
                const repeatedUnwind = this.targetPathOptional(rule.type) && this.targetPathOptional(other.type)
                    && JSON.stringify(target) === JSON.stringify(otherTarget) && JSON.stringify(rule.sourcePath) === JSON.stringify(other.sourcePath);
                const childOverride = prefix(target, otherTarget) && this.allowsChildOverrides(rule.type)
                    || prefix(otherTarget, target) && this.allowsChildOverrides(other.type);
                if (overlaps(target, otherTarget) && !repeatedUnwind && !childOverride) {
                    errors[`${key}.targetPath`] = 'Target paths must not overlap or conflict with another field rule’s target.';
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
