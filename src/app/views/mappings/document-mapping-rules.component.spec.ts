import {TestBed} from '@angular/core/testing';
import {HttpClientTestingModule, HttpTestingController} from '@angular/common/http/testing';
import {WebuiSettingsService} from '../../services/webui-settings.service';
import {DocumentMappingRulesComponent} from './document-mapping-rules.component';
import {DocumentRulesEditor, parseDocumentPath} from './document-mapping-rules';
import {DocumentMappingDetail, DocumentFieldRule} from './mapping.model';

describe('DocumentMappingRulesComponent', () => {
    const detail = {documentRules: {mode: 'ENTIRE_DOCUMENT', fields: []}, targetTypeOptions: ['INTEGER', 'DECIMAL', 'VARCHAR'],
        typeParameters: {DECIMAL: {minPrecision: 1, maxPrecision: 64, defaultPrecision: 19, maxScale: 64, defaultScale: 0}}} as unknown as DocumentMappingDetail;

    function setup() {
        const editor = new DocumentRulesEditor();
        editor.reset(detail);
        const fixture = TestBed.createComponent(DocumentMappingRulesComponent);
        fixture.componentRef.setInput('editor', editor);
        fixture.detectChanges();
        return {editor, fixture, view: fixture.nativeElement as HTMLElement};
    }

    it('offers expansion in both modes and preserves its target path on reload', () => {
        const {editor, fixture, view} = setup();
        editor.add();
        const row = editor.fields.at(0);
        row.patchValue({sourcePath: 'items', type: 'DOCUMENT_CONVERT_FIELD', targetType: 'INTEGER'});
        row.controls.type.setValue('DOCUMENT_UNWIND_FIELD');
        editor.changeRuleType(0);
        expect(row.controls.targetPath.value).toBe('items');
        expect(row.controls.targetType.value).toBeNull();
        for (const mode of ['ENTIRE_DOCUMENT', 'SELECTED_FIELDS'] as const) {
            editor.form.controls.mode.setValue(mode);
            fixture.detectChanges();
            expect(editor.form.valid).toBeTrue();
            const action = view.querySelector<HTMLSelectElement>('select[aria-label="Action for rule 1"]');
            expect(Array.from(action.options).find(option => option.value === 'DOCUMENT_UNWIND_FIELD')?.textContent?.trim()).toBe('Unwind');
            expect(editor.value().fields[0]).toEqual({type: 'DOCUMENT_UNWIND_FIELD', sourcePath: ['items'], targetPath: ['items'], targetType: null, precision: null, scale: null});
        }
        row.controls.targetPath.setValue('colors');
        const saved = editor.value();
        editor.reset({...detail, documentRules: saved});
        expect(editor.value()).toEqual(saved);
        expect(editor.form.valid).toBeTrue();
    });

    it('round trips editor DTOs and normalizes omitted response settings without marking them changed', () => {
        const {editor} = setup();
        const fields: DocumentFieldRule[] = [
            {type: 'DOCUMENT_COPY_FIELD', sourcePath: ['name'], targetPath: ['displayName'], targetType: null, precision: null, scale: null},
            {type: 'DOCUMENT_CONVERT_FIELD', sourcePath: ['amount'], targetPath: ['total'], targetType: 'INTEGER', precision: null, scale: null},
            {type: 'DOCUMENT_EXCLUDE_FIELD', sourcePath: ['internal'], targetPath: [], targetType: null, precision: null, scale: null},
            {type: 'DOCUMENT_UNWIND_FIELD', sourcePath: ['items'], targetPath: ['item'], targetType: null, precision: null, scale: null}
        ];
        const responseFields: DocumentFieldRule[] = JSON.parse(JSON.stringify(fields, (_key, value) => value === null ? undefined : value));
        editor.reset({...detail, documentRules: {mode: 'ENTIRE_DOCUMENT', fields: responseFields}});
        expect(editor.form.valid).toBeTrue();
        expect(editor.changed).toBeFalse();
        expect(editor.value().fields).toEqual(fields);
        editor.reset({...detail, documentRules: editor.value()});
        expect(editor.changed).toBeFalse();
        expect(editor.value().fields).toEqual(fields);
    });

    it('shows a visible error for overlapping expansion paths and allows repeated sources with distinct targets', () => {
        const {editor, fixture, view} = setup();
        editor.add();
        editor.fields.at(0).patchValue({type: 'DOCUMENT_UNWIND_FIELD', sourcePath: 'items', targetPath: 'first'});
        editor.add();
        editor.fields.at(1).patchValue({type: 'DOCUMENT_UNWIND_FIELD', sourcePath: 'items.tags', targetPath: 'second'});
        expect(editor.form.valid).toBeFalse();
        expect(editor.error(1, 'sourcePath')).toContain('Expansion paths must not overlap');
        fixture.detectChanges();
        const feedback = view.querySelector<HTMLElement>('tbody:nth-of-type(2) td:first-child .invalid-feedback');
        expect(feedback?.textContent).toContain('Expansion paths must not overlap another expansion path.');
        expect(window.getComputedStyle(feedback).display).toBe('block');
        expect(feedback.getBoundingClientRect().height).toBeGreaterThan(0);
        editor.fields.at(1).controls.sourcePath.setValue('items');
        expect(editor.form.valid).toBeTrue();
        expect(editor.error(1, 'sourcePath')).toBeNull();
        fixture.detectChanges();
        expect(view.querySelector('tbody:nth-of-type(2) td:first-child .invalid-feedback')).toBeNull();
    });

    beforeEach(() => TestBed.configureTestingModule({imports: [DocumentMappingRulesComponent, HttpClientTestingModule],
        providers: [{provide: WebuiSettingsService, useValue: {getConnection: () => '/api'}}]}));
    afterEach(() => TestBed.inject(HttpTestingController).verify());

    it('keeps rules and edits when switching between modes', () => {
        const {editor, fixture, view} = setup();
        view.querySelector<HTMLButtonElement>('button[aria-label="Add field rule"]').click();
        fixture.detectChanges();
        expect(editor.form.valid).toBeFalse();
        editor.fields.at(0).patchValue({sourcePath: 'customer.amount', type: 'DOCUMENT_CONVERT_FIELD', targetPath: 'payment.total',
            targetType: 'DECIMAL', precision: 12, scale: 2});
        fixture.detectChanges();
        expect(editor.form.valid).toBeTrue();
        expect(editor.value().fields[0]).toEqual({type: 'DOCUMENT_CONVERT_FIELD', sourcePath: ['customer', 'amount'], targetPath: ['payment', 'total'],
            targetType: 'DECIMAL', precision: 12, scale: 2});
        const selected = view.querySelector<HTMLInputElement>('input[value="SELECTED_FIELDS"]');
        selected.click();
        fixture.detectChanges();
        expect(editor.fields.length).toBe(1);
        expect(editor.value().fields[0]).toEqual({type: 'DOCUMENT_CONVERT_FIELD', sourcePath: ['customer', 'amount'], targetPath: ['payment', 'total'],
            targetType: 'DECIMAL', precision: 12, scale: 2});
        expect(editor.form.valid).toBeTrue();
        expect(view.textContent).toContain('Only selected fields will be included.');
        editor.fields.at(0).controls.targetPath.setValue('invoice.total');
        editor.add();
        editor.fields.at(1).patchValue({sourcePath: 'name', targetPath: 'buyer.name'});
        const fields = editor.value().fields;
        view.querySelector<HTMLInputElement>('input[value="ENTIRE_DOCUMENT"]').click();
        fixture.detectChanges();
        expect(editor.value().fields).toEqual(fields);
        expect(editor.form.valid).toBeTrue();
        editor.remove(1);
        selected.click();
        fixture.detectChanges();
        expect(editor.fields.length).toBe(1);
        expect(editor.value().fields[0].targetPath).toEqual(['invoice', 'total']);
    });

    it('preserves exclusions across mode switches and validates their mode', () => {
        const {editor, fixture, view} = setup();
        editor.add();
        editor.fields.at(0).patchValue({sourcePath: 'private', type: 'DOCUMENT_EXCLUDE_FIELD'});
        const rules = editor.value();
        editor.reset({...detail, documentRules: rules});
        editor.form.controls.mode.setValue('SELECTED_FIELDS');
        fixture.detectChanges();
        const action = view.querySelector<HTMLSelectElement>('select[formControlName="type"]');
        expect(action.selectedOptions[0].text).toBe('Exclude');
        expect(action.selectedOptions[0].disabled).toBeTrue();
        expect(view.textContent).toContain('Exclude is only available in entire-document mode.');
        expect(editor.form.valid).toBeFalse();
        editor.form.controls.mode.setValue('ENTIRE_DOCUMENT');
        fixture.detectChanges();
        expect(editor.value()).toEqual(rules);
        expect(editor.form.valid).toBeTrue();
        expect(editor.changed).toBeFalse();
    });

    it('rejects overlapping targets and invalid decimal settings, and allows selected identity fields', () => {
        const {editor} = setup();
        editor.form.controls.mode.setValue('SELECTED_FIELDS');
        editor.add();
        editor.fields.at(0).patchValue({sourcePath: 'name', targetPath: 'buyer'});
        editor.add();
        editor.fields.at(1).patchValue({sourcePath: 'amount', targetPath: 'buyer.total'});
        expect(editor.form.valid).toBeFalse();
        expect(editor.error(1, 'targetPath')).toContain('overlap');
        editor.fields.at(1).patchValue({targetPath: '_id'});
        expect(editor.form.valid).toBeTrue();
        editor.fields.at(1).patchValue({sourcePath: '_id'});
        expect(editor.form.valid).toBeTrue();
        expect(editor.error(1, 'sourcePath')).toBeNull();
        expect(editor.error(1, 'targetPath')).toBeNull();
        editor.fields.at(1).patchValue({type: 'DOCUMENT_CONVERT_FIELD', targetPath: 'amount', targetType: 'DECIMAL', precision: 3, scale: 4});
        expect(editor.form.valid).toBeFalse();
        editor.fields.at(1).patchValue({scale: 2});
        expect(editor.form.valid).toBeTrue();
    });

    it('treats identity paths as ordinary fields in entire-document mode', () => {
        const {editor, fixture, view} = setup();
        editor.add();
        const row = editor.fields.at(0);
        row.controls.sourcePath.setValue('_id');
        fixture.detectChanges();
        expect(row.controls.targetPath.value).toBe('_id');
        expect(editor.form.valid).toBeTrue();
        expect(editor.error(0, 'sourcePath')).toBeNull();
        expect(editor.error(0, 'targetPath')).toBeNull();
        expect(view.querySelectorAll('.is-invalid').length).toBe(0);
        expect(view.textContent).not.toContain('The _id field is preserved automatically.');
        row.controls.sourcePath.setValue('["_id"]');
        expect(editor.form.valid).toBeTrue();
        for (const configured of [
            {sourcePath: '_id', targetPath: 'identifier', type: 'DOCUMENT_COPY_FIELD' as const},
            {sourcePath: 'customerId', targetPath: '_id', type: 'DOCUMENT_COPY_FIELD' as const},
            {sourcePath: '_id.key', targetPath: '_id.key', type: 'DOCUMENT_COPY_FIELD' as const},
            {sourcePath: '_id', targetPath: '_id', type: 'DOCUMENT_CONVERT_FIELD' as const, targetType: 'VARCHAR'},
            {sourcePath: '_id', targetPath: '', type: 'DOCUMENT_EXCLUDE_FIELD' as const}
        ]) {
            row.patchValue(configured);
            expect(editor.form.valid).withContext(JSON.stringify(configured)).toBeTrue();
        }
        row.patchValue({sourcePath: '_id', targetPath: '_id', type: 'DOCUMENT_COPY_FIELD'});
        editor.add();
        editor.fields.at(1).patchValue({sourcePath: '_id', targetPath: '_id'});
        expect(editor.error(1, 'targetPath')).toContain('overlap');
    });

    it('shows backend errors against their rule and disables all rule controls for shared targets', () => {
        const {editor, fixture, view} = setup();
        editor.add();
        editor.fields.at(0).patchValue({sourcePath: 'name', type: 'DOCUMENT_COPY_FIELD', targetPath: 'buyer'});
        fixture.componentRef.setInput('serverError', {code: 'VALIDATION', message: 'Invalid rule', fieldErrors: {'rules.1.targetPath': 'Destination conflict'}});
        fixture.componentRef.setInput('disabled', true);
        fixture.detectChanges();
        expect(view.textContent).toContain('Destination conflict');
        expect(Array.from(view.querySelectorAll('input, select, button')).every(element => element.matches(':disabled'))).toBeTrue();
    });

    it('round trips literal dotted keys and distinguishes them from nested paths', () => {
        expect(parseDocumentPath('customer.name')).toEqual(['customer', 'name']);
        expect(parseDocumentPath('["customer.name"]')).toEqual(['customer.name']);
        expect(parseDocumentPath('items.0.name')).toBeNull();
        const editor = new DocumentRulesEditor();
        const rules = {mode: 'SELECTED_FIELDS' as const, fields: [{type: 'DOCUMENT_COPY_FIELD' as const, sourcePath: ['a.b'], targetPath: ['c.d'], targetType: null, precision: null, scale: null}]};
        editor.reset({...detail, documentRules: rules});
        expect(editor.value()).toEqual(rules);
        expect(editor.changed).toBeFalse();
    });

    it('offers Copy, Convert and Unwind in both modes, with editable targets and explicit types for Convert', () => {
        const {editor, fixture, view} = setup();
        for (const mode of ['ENTIRE_DOCUMENT', 'SELECTED_FIELDS'] as const) {
            editor.reset(detail);
            editor.form.controls.mode.setValue(mode);
            editor.add();
            editor.fields.at(0).patchValue({sourcePath: 'amount', targetPath: 'payment.total'});
            fixture.detectChanges();
            const action = view.querySelector<HTMLSelectElement>('select[formControlName="type"]');
            expect(Array.from(action.options, option => option.value)).toEqual(mode === 'ENTIRE_DOCUMENT' ? ['DOCUMENT_COPY_FIELD', 'DOCUMENT_CONVERT_FIELD', 'DOCUMENT_UNWIND_FIELD', 'DOCUMENT_SET_CONSTANT', 'DOCUMENT_EXCLUDE_FIELD'] : ['DOCUMENT_COPY_FIELD', 'DOCUMENT_CONVERT_FIELD', 'DOCUMENT_UNWIND_FIELD', 'DOCUMENT_SET_CONSTANT']);
            expect(view.querySelector<HTMLInputElement>('input[formControlName="targetPath"]').readOnly).toBeFalse();
            expect(view.querySelector('select[formControlName="targetType"]')).toBeNull();
            expect(editor.form.valid).toBeTrue();
            action.value = 'DOCUMENT_CONVERT_FIELD';
            action.dispatchEvent(new Event('change'));
            fixture.detectChanges();
            expect(editor.form.valid).toBeFalse();
            expect(view.textContent).not.toContain('Choose a target type for Convert');
            const targetType = view.querySelector<HTMLSelectElement>('select[formControlName="targetType"]');
            expect(targetType.selectedOptions[0].text).toBe('Select a target type');
            expect(targetType.selectedOptions[0].hidden).toBeTrue();
            expect(targetType.selectedOptions[0].disabled).toBeTrue();
            expect(editor.fields.at(0).controls.targetType.value).toBeNull();
            expect(Array.from(targetType.options).filter(option => !option.hidden).map(option => option.text)).toEqual(editor.targetTypes);
            editor.fields.at(0).patchValue({targetType: 'INTEGER'});
            expect(editor.form.valid).toBeTrue();
            expect(editor.value().fields[0].type).toBe('DOCUMENT_CONVERT_FIELD');
            expect(editor.value().fields[0].targetPath).toEqual(['payment', 'total']);
            action.value = 'DOCUMENT_COPY_FIELD';
            action.dispatchEvent(new Event('change'));
            fixture.detectChanges();
            expect(editor.value().fields[0].targetType).toBeNull();
        }
    });

    it('edits constants without a source path in both modes and round trips scalar values', () => {
        const {editor, fixture, view} = setup();
        for (const mode of ['ENTIRE_DOCUMENT', 'SELECTED_FIELDS'] as const) {
            editor.reset(detail);
            editor.form.controls.mode.setValue(mode);
            editor.add();
            const row = editor.fields.at(0);
            row.patchValue({sourcePath: 'oldSource', type: 'DOCUMENT_CONVERT_FIELD', targetType: 'INTEGER'});
            row.controls.type.setValue('DOCUMENT_SET_CONSTANT');
            editor.changeRuleType(0);
            row.patchValue({targetPath: 'metadata.system', value: 'CRM'});
            fixture.detectChanges();
            expect(view.querySelector('app-document-source-path')).toBeNull();
            expect(view.querySelector('input[formControlName="value"]')).not.toBeNull();
            expect(view.querySelector('textarea')).toBeNull();
            expect(editor.form.valid).toBeTrue();
            expect(editor.value().fields[0]).toEqual({type: 'DOCUMENT_SET_CONSTANT', sourcePath: [], targetPath: ['metadata', 'system'],
                targetType: null, precision: null, scale: null, value: 'CRM'});
            const constants: {type: typeof row.controls.valueType.value; input: string | null; value: DocumentFieldRule['value']}[] = [
                {type: 'STRING', input: '', value: ''},
                {type: 'STRING', input: 'CRM', value: 'CRM'},
                {type: 'STRING', input: '{}', value: '{}'},
                {type: 'STRING', input: '[]', value: '[]'},
                {type: 'NULL', input: null, value: null},
                {type: 'BOOLEAN', input: 'true', value: true},
                {type: 'BOOLEAN', input: 'false', value: false},
                {type: 'NUMBER', input: '42', value: 42},
                {type: 'NUMBER', input: '-1.25e2', value: -125},
                {type: 'NUMBER', input: '0', value: 0}
            ];
            for (const constant of constants) {
                editor.fields.at(0).patchValue({valueType: constant.type, value: constant.input});
                const saved = editor.value();
                expect(saved.fields[0].value).toEqual(constant.value);
                editor.reset({...detail, documentRules: saved});
                expect(editor.value()).toEqual(saved);
                expect(editor.fields.at(0).controls.valueType.value).toBe(constant.type);
                expect(editor.form.valid).toBeTrue();
                expect(editor.changed).toBeFalse();
            }
        }
    });

    it('validates scalar constants and target conflicts and omits constants from other actions', () => {
        const {editor} = setup();
        editor.add();
        const row = editor.fields.at(0);
        row.patchValue({type: 'DOCUMENT_SET_CONSTANT', targetPath: 'metadata.system', valueType: 'NUMBER', value: '{invalid'});
        expect(editor.form.valid).toBeFalse();
        expect(editor.error(0, 'value')).toContain('selected type');
        row.controls.valueType.setValue('NULL');
        editor.changeConstantType(0);
        expect(editor.form.valid).toBeTrue();
        editor.add();
        editor.fields.at(1).patchValue({sourcePath: 'name', targetPath: 'metadata'});
        expect(editor.error(1, 'targetPath')).toContain('overlap');
        editor.remove(1);
        row.controls.type.setValue('DOCUMENT_COPY_FIELD');
        editor.changeRuleType(0);
        expect(editor.value().fields[0].value).toBeUndefined();
        expect(editor.form.valid).toBeFalse();
        row.controls.sourcePath.setValue('system');
        expect(editor.form.valid).toBeTrue();
    });

    it('offers only scalar types without a default value and distinguishes unset, null and empty strings', () => {
        const {editor, fixture, view} = setup();
        editor.add();
        const row = editor.fields.at(0);
        row.patchValue({type: 'DOCUMENT_SET_CONSTANT', targetPath: 'system'});
        fixture.detectChanges();
        const type = view.querySelector<HTMLSelectElement>('select[formControlName="valueType"]');
        expect(Array.from(type.options, option => option.text)).toEqual(['String', 'Number', 'Boolean', 'Null']);
        expect(type.value).toBe('STRING');
        const input = view.querySelector<HTMLInputElement>('input[formControlName="value"]');
        expect(input.type).toBe('text');
        expect(input.value).toBe('');
        expect(input.placeholder).toBe('');
        expect(editor.form.valid).toBeFalse();
        expect(editor.value().fields[0].value).toBeUndefined();
        expect(JSON.parse(JSON.stringify(editor.value())).fields[0].hasOwnProperty('value')).toBeFalse();
        expect(editor.error(0, 'value')).toBe('Value is required.');
        type.value = 'NULL';
        type.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        expect(editor.form.valid).toBeTrue();
        expect(editor.value().fields[0].value).toBeNull();
        expect(JSON.parse(JSON.stringify(editor.value())).fields[0].hasOwnProperty('value')).toBeTrue();
        expect(view.querySelector('[formControlName="value"]')).toBeNull();
        type.value = 'STRING';
        type.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        expect(editor.form.valid).toBeFalse();
        row.controls.value.setValue('');
        expect(editor.form.valid).toBeTrue();
        expect(editor.value().fields[0].value).toBe('');
    });

    it('shows the appropriate input and requires an explicit boolean choice', () => {
        const {editor, fixture, view} = setup();
        editor.add();
        const row = editor.fields.at(0);
        row.patchValue({type: 'DOCUMENT_SET_CONSTANT', targetPath: 'enabled'});
        fixture.detectChanges();
        const type = view.querySelector<HTMLSelectElement>('select[formControlName="valueType"]');
        type.value = 'BOOLEAN';
        type.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        const boolean = view.querySelector<HTMLSelectElement>('select[formControlName="value"]');
        expect(boolean.selectedOptions[0].text).toBe('Select a value');
        expect(boolean.classList.contains('is-invalid')).toBeTrue();
        expect(view.querySelector('.invalid-feedback')).toBeNull();
        expect(editor.form.valid).toBeFalse();
        boolean.value = 'false';
        boolean.dispatchEvent(new Event('change'));
        expect(editor.form.valid).toBeTrue();
        expect(editor.value().fields[0].value).toBeFalse();
        type.value = 'NUMBER';
        type.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        expect(view.querySelector('input[formControlName="value"]')).not.toBeNull();
        expect(editor.form.valid).toBeFalse();
        expect(view.querySelector('textarea')).toBeNull();
    });

    it('keeps column and control widths stable when changing constant types', () => {
        const {editor, fixture, view} = setup();
        editor.add();
        editor.fields.at(0).patchValue({sourcePath: 'customer.name', targetPath: 'buyer.name'});
        editor.add();
        editor.fields.at(1).patchValue({type: 'DOCUMENT_SET_CONSTANT', targetPath: 'system'});
        fixture.detectChanges();
        const type = view.querySelector<HTMLSelectElement>('select[formControlName="valueType"]');
        const columnWidths = () => Array.from(view.querySelectorAll('th'), column => column.getBoundingClientRect().width);
        for (const width of [1200, 800, 500]) {
            view.style.width = `${width}px`;
            fixture.detectChanges();
            const expected = columnWidths();
            const rowHeight = view.querySelector('tbody:nth-of-type(2) tr').getBoundingClientRect().height;
            expect(expected.every(column => column > 0)).toBeTrue();
            for (const valueType of ['BOOLEAN', 'NULL', 'NUMBER', 'STRING']) {
                type.value = valueType;
                type.dispatchEvent(new Event('change'));
                fixture.detectChanges();
                columnWidths().forEach((column, i) => {
                    expect(Math.abs(column - expected[i])).withContext(`${width}px, ${valueType}, column ${i}`).toBeLessThan(1);
                });
                expect(Math.abs(view.querySelector('tbody:nth-of-type(2) tr').getBoundingClientRect().height - rowHeight))
                    .withContext(`${width}px, ${valueType}, row height`).toBeLessThan(1);
                const value = view.querySelector<HTMLInputElement | HTMLSelectElement>('[aria-label="Constant value for rule 2"]');
                if (valueType === 'NULL') {
                    expect((value as HTMLInputElement).readOnly).toBeTrue();
                    expect(value.value).toBe('null');
                    expect(editor.value().fields[1].value).toBeNull();
                    expect(view.querySelector<HTMLLabelElement>(`label[for="${value.id}"]`).control).toBe(value);
                }
                if (value) {
                    expect(Math.abs(value.getBoundingClientRect().width - type.getBoundingClientRect().width))
                        .withContext(`${width}px, ${valueType}, value control`).toBeLessThan(1);
                }
            }
        }
    });

    it('keeps field widths stable across rule actions, conversion settings and validation errors', () => {
        const {editor, fixture, view} = setup();
        for (const mode of ['ENTIRE_DOCUMENT', 'SELECTED_FIELDS'] as const) {
            editor.reset(detail);
            editor.form.controls.mode.setValue(mode);
            editor.add();
            editor.fields.at(0).patchValue({sourcePath: 'name', targetPath: 'mappedName'});
            fixture.detectChanges();
            const action = view.querySelector<HTMLSelectElement>('select[formControlName="type"]');
            const widths = () => Array.from(view.querySelectorAll('th'), column => column.getBoundingClientRect().width);
            for (const width of [1200, 800, 500]) {
                view.style.width = `${width}px`;
                fixture.detectChanges();
                const expected = widths();
                const verifyWidths = (state: string) => widths().forEach((actual, i) => {
                    expect(Math.abs(actual - expected[i])).withContext(`${mode}, ${width}px, ${state}, column ${i}`).toBeLessThan(1);
                });
                const actions = ['DOCUMENT_COPY_FIELD', 'DOCUMENT_CONVERT_FIELD', 'DOCUMENT_UNWIND_FIELD',
                    ...(mode === 'ENTIRE_DOCUMENT' ? ['DOCUMENT_EXCLUDE_FIELD'] : []), 'DOCUMENT_SET_CONSTANT'];
                for (const rule of actions) {
                    action.value = rule;
                    action.dispatchEvent(new Event('change'));
                    fixture.detectChanges();
                    verifyWidths(rule);
                    if (rule === 'DOCUMENT_CONVERT_FIELD') {
                        editor.fields.at(0).patchValue({targetType: 'DECIMAL', precision: 3, scale: 4});
                        fixture.detectChanges();
                        expect(view.textContent).toContain('Enter a decimal scale');
                        verifyWidths('conversion error');
                    }
                    if (rule === 'DOCUMENT_SET_CONSTANT') {
                        const type = view.querySelector<HTMLSelectElement>('select[formControlName="valueType"]');
                        for (const valueType of ['STRING', 'NUMBER', 'BOOLEAN', 'NULL']) {
                            type.value = valueType;
                            type.dispatchEvent(new Event('change'));
                            fixture.detectChanges();
                            verifyWidths(valueType);
                            if (valueType === 'NUMBER') {
                                const input = view.querySelector<HTMLInputElement>('input[formControlName="value"]');
                                const inputWidth = input.getBoundingClientRect().width;
                                input.value = 'wrong type';
                                input.dispatchEvent(new Event('input'));
                                input.dispatchEvent(new Event('blur'));
                                fixture.detectChanges();
                                expect(view.textContent).toContain('matching the selected type');
                                verifyWidths('constant value error');
                                expect(Math.abs(input.getBoundingClientRect().width - inputWidth)).toBeLessThan(1);
                                input.value = '42';
                                input.dispatchEvent(new Event('input'));
                                fixture.detectChanges();
                                verifyWidths('corrected constant value');
                            }
                        }
                    }
                }
            }
        }
    });

    it('preserves validation display for existing rule types when switching from a constant', () => {
        const {editor, fixture, view} = setup();
        editor.add();
        fixture.detectChanges();
        const action = view.querySelector<HTMLSelectElement>('select[formControlName="type"]');
        for (const rule of ['DOCUMENT_COPY_FIELD', 'DOCUMENT_CONVERT_FIELD', 'DOCUMENT_UNWIND_FIELD', 'DOCUMENT_EXCLUDE_FIELD']) {
            action.value = 'DOCUMENT_SET_CONSTANT';
            action.dispatchEvent(new Event('change'));
            editor.fields.at(0).controls.targetPath.setValue('');
            fixture.detectChanges();
            expect(view.querySelectorAll('.invalid-feedback').length).toBe(0);
            action.value = rule;
            action.dispatchEvent(new Event('change'));
            fixture.detectChanges();
            const path = view.querySelector<HTMLInputElement>(rule === 'DOCUMENT_EXCLUDE_FIELD'
                ? 'app-document-source-path input' : 'input[formControlName="targetPath"]');
            expect(path.classList.contains('is-invalid')).withContext(rule).toBeTrue();
            const cell = path.closest('td');
            expect(cell.querySelector('.invalid-feedback')).withContext(rule).toBeNull();
            path.value = '[invalid';
            path.dispatchEvent(new Event('input'));
            fixture.detectChanges();
            expect(cell.textContent).withContext(rule).toContain('Enter a valid field path');
            path.value = '';
            path.dispatchEvent(new Event('input'));
        }
    });

    it('marks invalid constant fields immediately and shows messages only after leaving each field', () => {
        const {editor, fixture, view} = setup();
        editor.add();
        fixture.detectChanges();
        const action = view.querySelector<HTMLSelectElement>('select[formControlName="type"]');
        action.value = 'DOCUMENT_SET_CONSTANT';
        action.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        expect(view.querySelectorAll('th')[3].textContent.trim()).toBe('Target type');
        const target = view.querySelector<HTMLInputElement>('input[formControlName="targetPath"]');
        const value = view.querySelector<HTMLInputElement>('input[formControlName="value"]');
        const label = view.querySelector<HTMLLabelElement>(`label[for="${value.id}"]`);
        expect(label.textContent.trim()).toBe('Value:');
        expect(label.control).toBe(value);
        expect(editor.form.valid).toBeFalse();
        expect(target.classList.contains('is-invalid')).toBeTrue();
        expect(value.classList.contains('is-invalid')).toBeTrue();
        expect(view.querySelectorAll('.invalid-feedback').length).toBe(0);
        target.dispatchEvent(new Event('blur'));
        fixture.detectChanges();
        expect(target.classList.contains('is-invalid')).toBeTrue();
        expect(value.classList.contains('is-invalid')).toBeTrue();
        expect(view.querySelector('td:nth-child(3) .invalid-feedback')).toBeNull();
        expect(target.placeholder).toBe('Enter a valid field path');
        expect(view.textContent).not.toContain('Value is required.');
        value.dispatchEvent(new Event('blur'));
        fixture.detectChanges();
        expect(value.classList.contains('is-invalid')).toBeTrue();
        expect(view.textContent).toContain('Value is required.');
        target.value = 'system';
        target.dispatchEvent(new Event('input'));
        value.value = 'CRM';
        value.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(editor.form.valid).toBeTrue();
        expect(target.classList.contains('is-invalid')).toBeFalse();
        expect(value.classList.contains('is-invalid')).toBeFalse();
        expect(view.querySelectorAll('.invalid-feedback').length).toBe(0);
    });

    it('waits for blur after switching to a constant even when its fields were previously touched', () => {
        const {editor, fixture, view} = setup();
        for (const mode of ['ENTIRE_DOCUMENT', 'SELECTED_FIELDS'] as const) {
            editor.reset(detail);
            editor.form.controls.mode.setValue(mode);
            editor.add();
            const row = editor.fields.at(0);
            row.controls.targetPath.setValue('[invalid');
            row.controls.targetPath.markAsTouched();
            row.controls.value.markAsTouched();
            fixture.detectChanges();
            const action = view.querySelector<HTMLSelectElement>('select[formControlName="type"]');
            action.value = 'DOCUMENT_SET_CONSTANT';
            action.dispatchEvent(new Event('change'));
            fixture.detectChanges();
            const target = view.querySelector<HTMLInputElement>('input[formControlName="targetPath"]');
            const value = view.querySelector<HTMLInputElement>('input[formControlName="value"]');
            expect(editor.form.valid).toBeFalse();
            expect(view.querySelectorAll('.invalid-feedback').length).toBe(0);
            target.dispatchEvent(new Event('blur'));
            fixture.detectChanges();
            expect(target.classList.contains('is-invalid')).toBeTrue();
            expect(value.classList.contains('is-invalid')).toBeTrue();
            expect(view.textContent).toContain('Enter a valid field path');
            value.dispatchEvent(new Event('blur'));
            fixture.detectChanges();
            expect(value.classList.contains('is-invalid')).toBeTrue();
            action.value = 'DOCUMENT_COPY_FIELD';
            action.dispatchEvent(new Event('change'));
            fixture.detectChanges();
            action.value = 'DOCUMENT_SET_CONSTANT';
            action.dispatchEvent(new Event('change'));
            fixture.detectChanges();
            expect(view.querySelectorAll('.invalid-feedback').length).toBe(0);
        }
    });
    it('waits for blur again after changing constant type and clears errors when the value is corrected', () => {
        const {editor, fixture, view} = setup();
        editor.add();
        editor.fields.at(0).patchValue({type: 'DOCUMENT_SET_CONSTANT', targetPath: 'system'});
        fixture.detectChanges();
        const type = view.querySelector<HTMLSelectElement>('select[formControlName="valueType"]');
        type.value = 'NUMBER';
        type.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        const number = view.querySelector<HTMLInputElement>('input[formControlName="value"]');
        number.value = 'invalid';
        number.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(editor.form.valid).toBeFalse();
        expect(number.classList.contains('is-invalid')).toBeTrue();
        expect(view.querySelector('.invalid-feedback')).toBeNull();
        number.dispatchEvent(new Event('blur'));
        fixture.detectChanges();
        expect(number.classList.contains('is-invalid')).toBeTrue();
        expect(view.textContent).toContain('matching the selected type');
        type.value = 'STRING';
        type.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        const string = view.querySelector<HTMLInputElement>('input[formControlName="value"]');
        expect(string.classList.contains('is-invalid')).toBeTrue();
        expect(view.querySelector('.invalid-feedback')).toBeNull();
        string.value = 'CRM';
        string.dispatchEvent(new Event('input'));
        string.dispatchEvent(new Event('blur'));
        fixture.detectChanges();
        expect(editor.form.valid).toBeTrue();
        expect(view.querySelector('.invalid-feedback')).toBeNull();
    });

    it('shows server errors for untouched constant fields in both document modes', () => {
        const {editor, fixture, view} = setup();
        for (const mode of ['ENTIRE_DOCUMENT', 'SELECTED_FIELDS'] as const) {
            editor.reset(detail);
            editor.form.controls.mode.setValue(mode);
            editor.add();
            editor.fields.at(0).patchValue({type: 'DOCUMENT_SET_CONSTANT', targetPath: 'system'});
            const index = mode === 'ENTIRE_DOCUMENT' ? 1 : 0;
            fixture.componentRef.setInput('serverError', {code: 'VALIDATION', message: 'Invalid rule', fieldErrors: {
                [`rules.${index}.targetPath`]: 'Invalid constant target', [`rules.${index}.value`]: 'Invalid constant value'
            }});
            fixture.detectChanges();
            expect(view.textContent).toContain('Invalid constant target');
            expect(view.textContent).toContain('Invalid constant value');
            expect(editor.fields.at(0).controls.value.touched).toBeFalse();
            expect(view.querySelectorAll('.is-invalid').length).toBe(2);
        }
    });

    it('rejects objects, arrays and values that do not match the selected scalar type', () => {
        const {editor} = setup();
        editor.add();
        const row = editor.fields.at(0);
        row.patchValue({type: 'DOCUMENT_SET_CONSTANT', targetPath: 'system'});
        for (const valueType of ['NUMBER', 'BOOLEAN'] as const) {
            for (const value of ['', '{invalid', 'null', '"text"', '1e400', '{}', '[]', '{"number":1}', '[1,null]']) {
                row.patchValue({valueType, value});
                expect(editor.form.valid).withContext(`${valueType}: ${value}`).toBeFalse();
            }
        }
        for (const invalid of [
            {valueType: 'NUMBER' as const, value: 'true'}, {valueType: 'BOOLEAN' as const, value: '0'}
        ]) {
            row.patchValue(invalid);
            expect(editor.form.valid).toBeFalse();
        }
        row.patchValue({valueType: 'STRING', value: 'null'});
        expect(editor.value().fields[0].value).toBe('null');
        expect(editor.form.valid).toBeTrue();
    });

    it('allows duplicate and overlapping source paths while rejecting overlapping destinations', () => {
        const {editor} = setup();
        editor.add();
        editor.fields.at(0).patchValue({sourcePath: 'address', targetPath: 'profile'});
        editor.add();
        editor.fields.at(1).patchValue({sourcePath: 'address.city', targetPath: 'city'});
        editor.add();
        editor.fields.at(2).patchValue({sourcePath: 'address.city', targetPath: 'otherCity'});
        expect(editor.form.valid).toBeTrue();
        editor.fields.at(2).patchValue({targetPath: 'profile.city'});
        expect(editor.form.valid).toBeFalse();
        expect(editor.error(2, 'targetPath')).toContain('overlap');
    });

    it('discovers on demand with bounded samples without changing saved rule settings', () => {
        const {editor, fixture, view} = setup();
        fixture.componentRef.setInput('source', {adapterId: 7, sourceEntityId: 30, sourceAllocationId: 60});
        fixture.detectChanges();
        const component = fixture.componentInstance;
        const http = TestBed.inject(HttpTestingController);
        http.expectNone('/api/discoverDocumentMappingSchema');
        component.sampleSize.setValue(1001);
        expect(component.canDiscover).toBeFalse();
        component.sampleSize.setValue(25);
        component.discover();
        const request = http.expectOne('/api/discoverDocumentMappingSchema');
        expect(request.request.body).toEqual({adapterId: 7, sourceEntityId: 30, sourceAllocationId: 60, sampleSize: 25});
        request.flush({fields: [{path: ['customer'], types: ['DOCUMENT']}, {path: ['customer', 'name'], types: ['VARCHAR']}],
            sampledDocuments: 25, truncated: true});
        fixture.detectChanges();
        expect(view.querySelector('.schema-status')).toBeNull();
        expect(view.textContent).not.toContain('Sampled 25 documents');
        expect(view.textContent).toContain('Discovery was truncated');
        expect(editor.changed).toBeFalse();
        expect(component.schema.fields.length).toBe(2);
    });

    it('keeps manual rules available when discovery fails or the source is empty and cancels stale requests', () => {
        const {editor, fixture, view} = setup();
        const component = fixture.componentInstance;
        const http = TestBed.inject(HttpTestingController);
        fixture.componentRef.setInput('source', {adapterId: 7, mappingId: 31, expectedRevision: 'r1'});
        fixture.detectChanges();
        component.discover();
        const pending = http.expectOne('/api/discoverDocumentMappingSchema');
        expect(pending.request.body).toEqual({adapterId: 7, mappingId: 31, expectedRevision: 'r1', sampleSize: 10});
        fixture.componentRef.setInput('source', {adapterId: 7, mappingId: 32, expectedRevision: 'r2'});
        fixture.detectChanges();
        expect(pending.cancelled).toBeTrue();
        component.discover();
        http.expectOne('/api/discoverDocumentMappingSchema').flush({message: 'Source unavailable'}, {status: 500, statusText: 'Error'});
        fixture.detectChanges();
        expect(view.querySelector('[role="alert"]').textContent.trim()).toBe('Source unavailable');
        editor.add();
        editor.fields.at(0).controls.sourcePath.setValue('manual.path');
        expect(editor.fields.at(0).controls.targetPath.value).toBe('manual.path');
        expect(editor.form.valid).toBeTrue();
        component.discover();
        http.expectOne('/api/discoverDocumentMappingSchema').flush({fields: [], sampledDocuments: 0, truncated: false});
        fixture.detectChanges();
        expect(view.textContent).toContain('The source collection is empty');
        expect(editor.value().fields[0].sourcePath).toEqual(['manual', 'path']);
    });

    it('auto-fills unchanged target paths and preserves customized destinations', () => {
        const {editor} = setup();
        editor.add();
        const row = editor.fields.at(0);
        row.controls.sourcePath.setValue('customer.name');
        expect(row.controls.targetPath.value).toBe('customer.name');
        row.controls.sourcePath.setValue('customer.city');
        expect(row.controls.targetPath.value).toBe('customer.city');
        row.controls.targetPath.setValue('buyer.city');
        row.controls.sourcePath.setValue('address.city');
        expect(row.controls.targetPath.value).toBe('buyer.city');
        row.controls.targetPath.setValue('');
        row.controls.sourcePath.setValue('["literal.dot"]');
        expect(row.controls.targetPath.value).toBe('["literal.dot"]');
        const rules = editor.value();
        editor.reset({...detail, documentRules: rules});
        editor.fields.at(0).controls.sourcePath.setValue('other');
        expect(editor.fields.at(0).controls.targetPath.value).toBe('other');
    });
});
