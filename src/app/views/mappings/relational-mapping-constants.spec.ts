import {RelationalConstantsEditor} from './relational-mapping-constants';
import {MappingDetail} from './mapping.model';

describe('RelationalConstantsEditor', () => {
    const detail = {availableRules: [{type: 'REL_CONSTANT_COLUMN', label: 'Constant', supportedTargetTypes: [], supportedDefaultTypes: [], supportedConstantTypes: ['STRING', 'NUMBER', 'BOOLEAN', 'NULL']}], constants: [], validation: {identifierMaxLength: 100, identifierPattern: '[a-zA-Z_][a-zA-Z0-9_]*',
        identifierMessage: 'Enter a valid identifier.'}} as unknown as MappingDetail;

    function setup() {
        const editor = new RelationalConstantsEditor();
        editor.sourceNames = () => ['id', 'name'];
        editor.normalize = name => name.toLowerCase();
        editor.reset(detail);
        return editor;
    }

    it('validates constants against the server declaration and exposes only those choices', () => {
        const editor = setup();
        editor.reset({...detail, availableRules: [{type: 'REL_CONSTANT_COLUMN', label: 'Constant',
            supportedTargetTypes: [], supportedDefaultTypes: [], supportedConstantTypes: ['NULL']}]});
        expect(editor.supportedTypes).toEqual(['NULL']);
        editor.add();
        editor.fields.at(0).patchValue({logicalName: 'empty', valueType: 'STRING', value: 'CRM'});
        expect(editor.form.invalid).toBeTrue();
        editor.fields.at(0).controls.valueType.setValue('NULL');
        expect(editor.form.valid).toBeTrue();
        editor.reset({...detail, availableRules: []});
        expect(editor.supportedTypes).toEqual([]);
    });

    it('accepts each scalar kind and preserves zero, false and explicit null', () => {
        const editor = setup();
        for (const [type, value, expected] of [['STRING', 'CRM', 'CRM'], ['NUMBER', '0', 0], ['BOOLEAN', 'false', false], ['NULL', null, null]] as const) {
            editor.add();
            const i = editor.fields.length - 1;
            editor.fields.at(i).patchValue({logicalName: 'value_' + i, valueType: type, value});
            expect(editor.value()[i].value).toEqual(expected);
        }
        expect(editor.form.valid).toBeTrue();
    });

    it('rejects collisions with source columns and other constants using namespace case rules', () => {
        const editor = setup();
        editor.add();
        editor.fields.at(0).patchValue({logicalName: 'ID', valueType: 'STRING', value: 'CRM'});
        expect(editor.error(0, 'logicalName')).toContain('unique');
        editor.fields.at(0).controls.logicalName.setValue('origin');
        editor.add();
        editor.fields.at(1).patchValue({logicalName: 'ORIGIN', valueType: 'NULL'});
        expect(editor.form.invalid).toBeTrue();
        editor.remove(1);
        expect(editor.form.valid).toBeTrue();
    });

    it('restores target identities and rejects invalid numeric input', () => {
        const editor = setup();
        editor.reset({...detail, constants: [{logicalColumnId: 99, logicalName: 'amount', value: 42.5}]});
        expect(editor.value()).toEqual([{logicalColumnId: 99, logicalName: 'amount', value: 42.5}]);
        editor.fields.at(0).controls.value.setValue('not a number');
        expect(editor.form.invalid).toBeTrue();
        expect(editor.error(0, 'value')).toBeTruthy();
        editor.changeType(0);
        expect(editor.fields.at(0).controls.value.value).toBeNull();
    });

    it('keeps required fields red without tooltips and waits for blur on nonempty local errors', () => {
        const editor = setup();
        editor.add();
        const row = editor.fields.at(0);
        row.markAllAsTouched();
        for (const field of ['logicalName', 'valueType', 'value']) {
            expect(editor.error(0, field)).toBeTruthy();
            expect(editor.tooltipError(0, field)).toBeNull();
        }
        row.markAsUntouched();
        row.patchValue({logicalName: 'invalid name', valueType: 'NUMBER', value: 'invalid'});
        expect(editor.tooltipError(0, 'logicalName')).toBeNull();
        expect(editor.tooltipError(0, 'value')).toBeNull();
        row.controls.value.markAsTouched();
        expect(editor.tooltipError(0, 'value')).toContain('matching the selected type');
        expect(editor.tooltipError(0, 'logicalName')).toBeNull();
        row.controls.value.setValue('0');
        expect(editor.tooltipError(0, 'value')).toBeNull();
        editor.changeType(0);
        expect(row.controls.value.touched).toBeFalse();
        expect(editor.tooltipError(0, 'value')).toBeNull();
    });

    it('prioritizes server errors before blur while suppressing empty and whitespace-only tooltips', () => {
        const editor = setup();
        editor.add();
        const row = editor.fields.at(0);
        const server = {code: 'VALIDATION', message: 'Invalid constant', fieldErrors: {'constants.0.logicalName': 'Rejected name',
            'constants.0.value': 'Rejected value', 'constants.0.valueType': 'Rejected type'}};
        expect(editor.tooltipError(0, 'value', server)).toBeNull();
        expect(editor.tooltipError(0, 'valueType', server)).toBeNull();
        row.patchValue({logicalName: 'origin', valueType: 'NUMBER', value: 'invalid'});
        expect(row.touched).toBeFalse();
        expect(editor.tooltipError(0, 'logicalName', server)).toBe('Rejected name');
        expect(editor.tooltipError(0, 'value', server)).toBe('Rejected value');
        expect(editor.tooltipError(0, 'valueType', server)).toBe('Rejected type');
        row.controls.value.setValue('   ');
        expect(editor.tooltipError(0, 'value', server)).toBeNull();
        row.controls.valueType.setValue('STRING');
        expect(editor.value()[0].value).toBe('   ');
        expect(editor.form.valid).toBeTrue();
    });

    it('requires a type without marking an already entered value invalid before its type is chosen', () => {
        const editor = setup();
        editor.add();
        editor.fields.at(0).patchValue({logicalName: 'origin', value: 'CRM'});
        expect(editor.form.invalid).toBeTrue();
        expect(editor.error(0, 'valueType')).toBe('Choose a type.');
        expect(editor.error(0, 'value')).toBeNull();
        editor.fields.at(0).controls.valueType.setValue('STRING');
        expect(editor.form.valid).toBeTrue();
    });

    it('counts included source columns when enforcing the mapping rule limit', () => {
        const editor = setup();
        let included = 1000;
        editor.includedSourceCount = () => included;
        editor.add();
        editor.fields.at(0).patchValue({logicalName: 'origin', valueType: 'NULL'});
        expect(editor.error(-1, '')).toBe('Specify at most 1000 mapping rules.');
        expect(editor.form.invalid).toBeTrue();
        included = 999;
        editor.form.updateValueAndValidity();
        expect(editor.form.valid).toBeTrue();
        expect(editor.error(-1, '')).toBeNull();
    });
});
