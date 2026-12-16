import {FormArray, FormControl, FormGroup} from '@angular/forms';
import {MappingDetail, MappingError, RelConstantColumn} from './mapping.model';
import {MappingScalarType, mappingScalarType, parseMappingScalar} from './mapping-scalar-value';

function constantForm(constant?: RelConstantColumn) {
    return new FormGroup({
        logicalColumnId: new FormControl<number | null>(constant?.logicalColumnId ?? null),
        logicalName: new FormControl(constant?.logicalName ?? '', {nonNullable: true}),
        valueType: new FormControl<MappingScalarType | null>(mappingScalarType(constant?.value)),
        value: new FormControl<string | null>(constant?.value == null ? null
            : typeof constant.value === 'string' ? constant.value : JSON.stringify(constant.value))
    });
}

export class RelationalConstantsEditor {
    private detail: MappingDetail;
    sourceNames: () => string[] = () => [];
    includedSourceCount: () => number = () => 0;
    normalize: (name: string) => string = name => name;
    private errors: Record<string, string> = {};
    readonly form = new FormGroup({fields: new FormArray<ReturnType<typeof constantForm>>([])}, {validators: () => {
        this.errors = this.validate();
        return Object.keys(this.errors).length ? {constants: true} : null;
    }});

    get fields() { return this.form.controls.fields; }

    get rule() { return this.detail?.availableRules?.find(rule => rule.type === 'REL_CONSTANT_COLUMN'); }

    get supportedTypes() { return this.rule?.supportedConstantTypes ?? []; }

    reset(detail: MappingDetail) {
        this.detail = detail;
        this.fields.clear({emitEvent: false});
        (detail.constants ?? []).forEach(constant => this.fields.push(constantForm(constant), {emitEvent: false}));
        this.form.markAsPristine();
        this.form.updateValueAndValidity({emitEvent: false});
    }

    add() { this.fields.push(constantForm()); }
    remove(index: number) { this.fields.removeAt(index); }
    changeType(index: number) { this.fields.at(index).controls.value.reset(); }

    value(): RelConstantColumn[] {
        return this.fields.getRawValue().map(row => ({logicalColumnId: row.logicalColumnId, logicalName: row.logicalName.trim(),
            value: parseMappingScalar(row.value, row.valueType)}));
    }

    error(index: number, field: string, serverError?: MappingError): string | null {
        const key = index < 0 ? 'constants' : `constants.${index}${field ? '.' + field : ''}`;
        return serverError?.fieldErrors?.[key] ?? this.errors[key] ?? null;
    }

    tooltipError(index: number, field: string, serverError?: MappingError): string | null {
        const control = this.fields.at(index).get(field);
        const value = control?.value;
        if ((['logicalName', 'value'].includes(field) && !value?.trim()) || (field === 'valueType' && !value)) {
            return null;
        }
        return control?.touched ? this.error(index, field, serverError)
            : serverError?.fieldErrors?.[`constants.${index}.${field}`] ?? null;
    }

    private validate(): Record<string, string> {
        if (!this.form || !this.detail) { return {}; }
        const errors: Record<string, string> = {};
        const names = new Set(this.sourceNames().map(name => this.normalize(name.trim())));
        if (this.fields.length + this.includedSourceCount() > 1000) { errors.constants = 'Specify at most 1000 mapping rules.'; }
        this.value().forEach((constant, i) => {
            const key = `constants.${i}`;
            const name = constant.logicalName;
            const original = this.detail.constants?.find(saved => saved.logicalColumnId === constant.logicalColumnId);
            const validation = this.detail.validation;
            if (!name || name !== original?.logicalName && (name.length > validation.identifierMaxLength
                || !new RegExp(`^(?:${validation.identifierPattern})$`).test(name))) {
                errors[key + '.logicalName'] = validation.identifierMessage;
            } else if (names.has(this.normalize(name))) {
                errors[key + '.logicalName'] = 'Logical column names must be unique.';
            } else if (this.detail.constants?.some(saved => saved.logicalColumnId !== constant.logicalColumnId
                && this.normalize(saved.logicalName) === this.normalize(name))) {
                errors[key + '.logicalName'] = 'This name belongs to another column. Simultaneous name swaps are not supported.';
            }
            names.add(this.normalize(name));
            const row = this.fields.at(i);
            if (!row.controls.valueType.value || !this.supportedTypes.includes(row.controls.valueType.value)) {
                errors[key + '.valueType'] = 'Choose a type.';
            }
            if (constant.value === undefined && (row.controls.valueType.value || !row.controls.value.value)) {
                errors[key + '.value'] = !row.controls.value.value ? 'Value is required.' : 'Enter a valid value matching the selected type.';
            }
        });
        return errors;
    }
}
