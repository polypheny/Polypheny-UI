import {ComponentFixture, fakeAsync, TestBed, tick} from '@angular/core/testing';
import {By} from '@angular/platform-browser';
import {TooltipDirective} from 'ngx-bootstrap/tooltip';
import {HttpClientTestingModule, HttpTestingController} from '@angular/common/http/testing';
import {WebuiSettingsService} from '../../services/webui-settings.service';
import {DocumentMappingRulesComponent} from './document-mapping-rules.component';
import {DocumentSourcePathComponent} from './document-source-path.component';
import {DocumentRulesEditor, formatDocumentPath, parseDocumentPath} from './document-mapping-rules';
import {DocumentMappingDetail, DocumentFieldRule, DocumentSchemaSource} from './mapping.model';

describe('DocumentMappingRulesComponent', () => {
    const detail = {availableRules: [{type: 'DOCUMENT_COPY_FIELD', label: 'Copy', allowsChildOverrides: true, supportedTargetTypes: [], supportedDefaultTypes: ['STRING', 'NUMBER', 'BOOLEAN', 'NULL'], supportedConstantTypes: []}, {type: 'DOCUMENT_CONVERT_FIELD', label: 'Convert', supportedTargetTypes: ['BOOLEAN', 'INTEGER', 'BIGINT', 'DECIMAL', 'DOUBLE', 'VARCHAR', 'DATE', 'TIME', 'TIMESTAMP'], supportedDefaultTypes: ['STRING', 'NUMBER', 'BOOLEAN', 'NULL', 'ERROR'], supportedConstantTypes: []},
            {type: 'DOCUMENT_UNWIND_FIELD', label: 'Unwind', targetPathOptional: true, allowsChildOverrides: true, supportedTargetTypes: [], supportedDefaultTypes: [], supportedConstantTypes: []}, {type: 'DOCUMENT_CONSTANT', label: 'Constant', supportedTargetTypes: [], supportedDefaultTypes: [], supportedConstantTypes: ['STRING', 'NUMBER', 'BOOLEAN', 'NULL']}, {type: 'DOCUMENT_EXCLUDE_FIELD', label: 'Exclude', supportedTargetTypes: [], supportedDefaultTypes: [], supportedConstantTypes: []}], documentRules: {mode: 'ENTIRE_DOCUMENT', fields: []}, targetTypeOptions: ['INTEGER', 'DECIMAL', 'VARCHAR'],
        typeParameters: {DECIMAL: {minPrecision: 1, maxPrecision: 64, defaultPrecision: 19, maxScale: 64, defaultScale: 0}}} as unknown as DocumentMappingDetail;

    function setup() {
        const editor = new DocumentRulesEditor();
        editor.reset(detail);
        const fixture = TestBed.createComponent(DocumentMappingRulesComponent);
        fixture.componentRef.setInput('editor', editor);
        fixture.detectChanges();
        return {editor, fixture, view: fixture.nativeElement as HTMLElement};
    }

    function tooltipFor(fixture: ComponentFixture<DocumentMappingRulesComponent>, selector: string): TooltipDirective {
        return fixture.debugElement.query(By.css(selector)).injector.get(TooltipDirective);
    }

    function tooltipMessages(fixture: ComponentFixture<DocumentMappingRulesComponent>): string {
        return fixture.debugElement.queryAll(By.directive(TooltipDirective))
            .map(element => element.injector.get(TooltipDirective).tooltip).filter(Boolean).join(' ');
    }

    it('uses per-rule server type lists for choices and validation without fallback options', () => {
        const {editor, fixture, view} = setup();
        const availableRules = detail.availableRules.map(rule => ({...rule,
            supportedTargetTypes: rule.type === 'DOCUMENT_CONVERT_FIELD' ? ['VARCHAR'] : [],
            supportedDefaultTypes: rule.type === 'DOCUMENT_COPY_FIELD' ? ['NULL'] as const : [],
            supportedConstantTypes: rule.type === 'DOCUMENT_CONSTANT' ? ['BOOLEAN'] as const : []
        }));
        editor.reset({...detail, availableRules: availableRules as unknown as DocumentMappingDetail['availableRules']});
        editor.add();
        const row = editor.fields.at(0);
        row.patchValue({type: 'DOCUMENT_CONSTANT', targetPath: 'enabled', valueType: 'BOOLEAN', value: 'false'});
        fixture.detectChanges();
        const options = (control: string) => Array.from(view.querySelector<HTMLSelectElement>(`[formControlName="${control}"]`).options)
            .filter(option => !option.hidden).map(option => option.value);
        expect(options('valueType')).toEqual(['BOOLEAN']);
        expect(editor.form.valid).toBeTrue();
        row.patchValue({valueType: 'STRING', value: 'disabled'});
        expect(editor.form.invalid).toBeTrue();
        row.patchValue({type: 'DOCUMENT_COPY_FIELD', sourcePath: 'source', defaultEnabled: true, defaultType: 'NULL'});
        fixture.detectChanges();
        expect(options('defaultType')).toEqual(['NULL']);
        expect(editor.form.valid).toBeTrue();
        row.controls.defaultType.setValue('ERROR');
        expect(editor.form.invalid).toBeTrue();
        row.patchValue({type: 'DOCUMENT_CONVERT_FIELD', targetType: 'INTEGER', defaultEnabled: false});
        fixture.detectChanges();
        expect(Array.from(view.querySelector<HTMLSelectElement>('[formControlName="targetType"]').options)
            .filter(option => !option.hidden).map(option => option.text)).toEqual(['VARCHAR']);
        expect(editor.targetTypes('DOCUMENT_CONVERT_FIELD')).toEqual(['VARCHAR']);
        expect(editor.form.invalid).toBeTrue();
        row.controls.targetType.setValue('VARCHAR');
        expect(editor.form.valid).toBeTrue();
        editor.reset({...detail, availableRules: []});
        expect(editor.targetTypes('DOCUMENT_CONVERT_FIELD')).toEqual([]);
        expect(editor.defaultTypes('DOCUMENT_COPY_FIELD')).toEqual([]);
        expect(editor.constantTypes('DOCUMENT_CONSTANT')).toEqual([]);
    });

    it('defaults to including empty documents and restores saved output options without changing field rules', () => {
        const {editor, fixture, view} = setup();
        expect(view.querySelector('legend').textContent).toBe('Output options');
        for (const mode of ['ENTIRE_DOCUMENT', 'SELECTED_FIELDS'] as const) {
            editor.reset({...detail, documentRules: {mode, fields: [{type: 'DOCUMENT_CONSTANT', sourcePath: [], targetPath: ['system'], value: 'CRM'}]}});
            fixture.detectChanges();
            const checkbox = () => view.querySelector<HTMLInputElement>('[formControlName="includeEmptyDocuments"]');
            expect(checkbox().checked).toBeTrue();
            expect(editor.changed).toBeFalse();
            const fields = editor.value().fields;
            checkbox().click();
            fixture.detectChanges();
            expect(editor.value().includeEmptyDocuments).toBeFalse();
            expect(editor.value().fields).toEqual(fields);
            expect(editor.changed).toBeTrue();
            expect(editor.form.valid).toBeTrue();
            const saved = editor.value();
            editor.reset({...detail, documentRules: saved});
            fixture.detectChanges();
            expect(checkbox().checked).toBeFalse();
            expect(editor.changed).toBeFalse();
            checkbox().click();
            fixture.detectChanges();
            expect(editor.changed).toBeTrue();
            editor.reset({...detail, documentRules: saved});
            fixture.detectChanges();
            expect(checkbox().checked).toBeFalse();
            expect(editor.value()).toEqual(saved);
        }
    });

    it('shows output-mode guidance without the source and Unwind execution explanation', () => {
        const {editor, fixture, view} = setup();
        expect(view.textContent).toContain('All source fields are retained unless explicitly excluded.');
        expect(view.textContent).toContain('Writes replace existing target fields.');
        expect(view.textContent).toContain('Excluded paths stay absent after writes.');
        expect(view.textContent).not.toContain('All rules read the original source.');
        expect(view.textContent).not.toContain('Unwind creates separate documents containing only its own target field.');
        editor.add();
        editor.fields.at(0).patchValue({sourcePath: 'name', targetPath: 'existingName'});
        editor.add();
        editor.fields.at(1).patchValue({type: 'DOCUMENT_EXCLUDE_FIELD', sourcePath: 'existingName', targetPath: ''});
        expect(editor.form.valid).toBeTrue();
        const saved = editor.value();
        editor.reset({...detail, documentRules: saved});
        expect(editor.value()).toEqual(saved);
        editor.remove(1);
        editor.form.controls.mode.setValue('SELECTED_FIELDS');
        fixture.detectChanges();
        expect(view.textContent).toContain('Only fields produced by rules will be included.');
        expect(view.textContent).not.toContain('All source fields are retained unless explicitly excluded.');
        expect(view.textContent).not.toContain('All rules read the original source.');
        expect(view.textContent).not.toContain('Unwind creates separate documents containing only its own target field.');
        expect(editor.form.valid).toBeTrue();
    });

    it('uses backend rule labels and order while keeping Exclude restricted to entire documents', () => {
        const {editor, fixture, view} = setup();
        const availableRules = detail.availableRules.map(rule => ({...rule, label: 'Server ' + rule.label}));
        editor.reset({...detail, availableRules});
        editor.add();
        fixture.detectChanges();
        const options = () => Array.from(view.querySelectorAll<HTMLOptionElement>('select[formControlName="type"] option'));
        expect(options().map(option => ({type: option.value, label: option.text}))).toEqual(availableRules.map(({type, label}) => ({type, label})));
        expect(options().find(option => option.value === 'DOCUMENT_CONSTANT').text).toBe('Server Constant');
        editor.form.controls.mode.setValue('SELECTED_FIELDS');
        fixture.detectChanges();
        expect(options().some(option => option.value === 'DOCUMENT_EXCLUDE_FIELD')).toBeFalse();
        editor.fields.at(0).controls.type.setValue('DOCUMENT_EXCLUDE_FIELD');
        fixture.detectChanges();
        expect(options().find(option => option.value === 'DOCUMENT_EXCLUDE_FIELD').disabled).toBeTrue();
        editor.reset({...detail, availableRules: availableRules.map(rule => ({...rule, label: 'Updated ' + rule.label}))});
        editor.add();
        fixture.detectChanges();
        expect(options()[0].text).toBe('Updated Server Copy');
    });

    it('displays each saved rule and conversion target type after loading the editor', () => {
        const {editor, fixture, view} = setup();
        for (const mode of ['ENTIRE_DOCUMENT', 'SELECTED_FIELDS'] as const) {
            for (const option of detail.availableRules) {
                if (mode === 'SELECTED_FIELDS' && option.type === 'DOCUMENT_EXCLUDE_FIELD') {
                    continue;
                }
                const rule: DocumentFieldRule = {type: option.type, sourcePath: option.type === 'DOCUMENT_CONSTANT' ? [] : ['source'],
                    targetPath: option.type === 'DOCUMENT_EXCLUDE_FIELD' ? [] : ['target'],
                    ...(option.type === 'DOCUMENT_CONVERT_FIELD' ? {targetType: 'INTEGER'} : {}),
                    ...(option.type === 'DOCUMENT_CONSTANT' ? {value: false} : {})};
                editor.reset({...detail, documentRules: {mode, fields: [rule]}});
                fixture.detectChanges();
                expect(view.querySelector<HTMLSelectElement>('[formControlName="type"]').selectedOptions[0].text).toBe(option.label);
            }
            const targetTypeOptions = ['BOOLEAN', 'INTEGER', 'BIGINT', 'DECIMAL', 'DOUBLE', 'VARCHAR', 'DATE', 'TIME', 'TIMESTAMP'];
            for (const targetType of targetTypeOptions) {
                editor.reset({...detail, availableRules: detail.availableRules.map(rule => rule.type === 'DOCUMENT_CONVERT_FIELD' ? {...rule, supportedTargetTypes: targetTypeOptions} : rule), documentRules: {mode, fields: [
                    {type: 'DOCUMENT_CONVERT_FIELD', sourcePath: ['source'], targetPath: ['target'], targetType}
                ]}});
                fixture.detectChanges();
                expect(view.querySelector<HTMLSelectElement>('[formControlName="targetType"]').selectedOptions[0].text).toBe(targetType);
                expect(editor.fields.at(0).controls.targetType.value).toBe(targetType);
            }
        }
    });

    it('offers expansion in both modes and preserves its target path on reload', () => {
        const {editor, fixture, view} = setup();
        editor.add();
        const row = editor.fields.at(0);
        row.patchValue({sourcePath: 'items', type: 'DOCUMENT_CONVERT_FIELD', targetType: 'INTEGER'});
        row.controls.type.setValue('DOCUMENT_UNWIND_FIELD');
        editor.changeRuleType(0);
        expect(row.controls.targetPath.value).toBe('');
        row.controls.sourcePath.setValue('items');
        expect(row.controls.targetPath.value).toBe('items');
        expect(row.controls.targetType.value).toBeNull();
        for (const mode of ['ENTIRE_DOCUMENT', 'SELECTED_FIELDS'] as const) {
            editor.form.controls.mode.setValue(mode);
            fixture.detectChanges();
            expect(editor.form.valid).toBeTrue();
            const action = view.querySelector<HTMLSelectElement>('select[aria-label="Rule for row 1"]');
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

    it('allows Unwind bases with child overrides while preserving original sources', () => {
        const {editor, fixture, view} = setup();
        editor.add();
        editor.fields.at(0).patchValue({type: 'DOCUMENT_UNWIND_FIELD', sourcePath: 'items', targetPath: 'first'});
        editor.add();
        editor.fields.at(1).patchValue({type: 'DOCUMENT_UNWIND_FIELD', sourcePath: 'items[].tags', targetPath: 'first.nested'});
        expect(editor.form.valid).toBeTrue();
        expect(editor.error(1, 'sourcePath')).toBeNull();
        fixture.detectChanges();
        const source = view.querySelector<HTMLInputElement>('tbody:nth-of-type(2) app-document-source-path input');
        expect(source.classList.contains('is-invalid')).toBeFalse();
        expect(tooltipFor(fixture, 'tbody:nth-of-type(2) app-document-source-path input').tooltip).toBeNull();
        expect(view.querySelector('.invalid-feedback')).toBeNull();
        editor.fields.at(1).controls.sourcePath.setValue('items');
        expect(editor.form.valid).toBeTrue();
        expect(editor.error(1, 'sourcePath')).toBeNull();
        fixture.detectChanges();
        expect(view.querySelector('tbody:nth-of-type(2) td:first-child .invalid-feedback:not(.invisible)')).toBeNull();
    });

    it('allows postcode conversion inside an Unwind array and validates optional root targets from server metadata', () => {
        const {editor, fixture, view} = setup();
        editor.form.controls.mode.setValue('SELECTED_FIELDS');
        editor.add();
        editor.fields.at(0).patchValue({type: 'DOCUMENT_UNWIND_FIELD', sourcePath: 'addresses', targetPath: 'address'});
        editor.add();
        editor.fields.at(1).patchValue({type: 'DOCUMENT_CONVERT_FIELD', sourcePath: 'addresses[].postcode', targetPath: 'address[].postcode', targetType: 'INTEGER'});
        expect(editor.form.valid).toBeTrue();
        const saved = editor.value();
        editor.reset({...detail, documentRules: saved});
        editor.fields.at(0).controls.targetPath.setValue('');
        editor.remove(1);
        fixture.detectChanges();
        expect(editor.form.valid).toBeTrue();
        expect(editor.value().fields[0].targetPath).toEqual([]);
        expect(view.querySelector<HTMLInputElement>('[formControlName="targetPath"]').placeholder).toBe('Document root');
        expect(view.querySelector<HTMLInputElement>('[formControlName="targetPath"]').value).toBe('');
        expect(tooltipFor(fixture, '[formControlName="targetPath"]').tooltip).toBeNull();
        editor.fields.at(0).controls.sourcePath.setValue('persons[].addresses');
        expect(editor.fields.at(0).controls.targetPath.value).toBe('');
        expect(editor.form.valid).toBeTrue();
        editor.add();
        editor.fields.at(1).patchValue({type: 'DOCUMENT_UNWIND_FIELD', sourcePath: 'other', targetPath: ''});
        expect(editor.form.invalid).toBeTrue();
        fixture.detectChanges();
        expect(editor.error(1, 'targetPath')).toBe('Only one empty Unwind target is allowed.');
        expect(tooltipFor(fixture, 'tbody:nth-of-type(2) [formControlName="targetPath"]').tooltip).toBe('Only one empty Unwind target is allowed.');
        expect(tooltipFor(fixture, 'tbody:nth-of-type(1) [formControlName="targetPath"]').tooltip).toBeNull();
        editor.remove(1);
        editor.reset({...detail, availableRules: detail.availableRules.map(rule => ({...rule, targetPathOptional: false})), documentRules: editor.value()});
        expect(editor.form.invalid).toBeTrue();
    });

    it('preserves intermediate array traversal in an automatically filled Unwind target', () => {
        const {editor} = setup();
        editor.add();
        const row = editor.fields.at(0);
        row.controls.type.setValue('DOCUMENT_UNWIND_FIELD');
        row.controls.sourcePath.setValue('persons[].addresses');
        expect(row.controls.targetPath.value).toBe('persons[].addresses');
        expect(editor.form.valid).toBeTrue();
        row.controls.sourcePath.setValue('groups[].addresses');
        expect(row.controls.targetPath.value).toBe('groups[].addresses');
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
        expect(view.textContent).toContain('Only fields produced by rules will be included.');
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
        expect(tooltipMessages(fixture)).toContain('Exclude is only available in entire-document mode.');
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
        editor.fields.at(0).patchValue({sourcePath: 'name', targetPath: 'buyer.total'});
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
        expect(tooltipMessages(fixture)).toContain('Destination conflict');
        expect(Array.from(view.querySelectorAll('input, select, button')).every(element => element.matches(':disabled'))).toBeTrue();
    });

    it('uses dots as nested path delimiters and rejects literal dotted segments', () => {
        expect(parseDocumentPath('customer.name')).toEqual(['customer', 'name']);
        expect(parseDocumentPath('["customer.name"]')).toBeNull();
        expect(parseDocumentPath('items.0.name')).toBeNull();
        const {editor} = setup();
        editor.add();
        editor.fields.at(0).patchValue({sourcePath: '["a.b"]', targetPath: 'target'});
        expect(editor.form.invalid).toBeTrue();
        expect(editor.error(0, 'sourcePath')).toContain('valid field path');
    });

    it('round trips explicit array traversal and literal bracket keys', () => {
        expect(parseDocumentPath('addresses[].city')).toEqual(['addresses', '*', 'city']);
        expect(parseDocumentPath('groups[].addresses[].city')).toEqual(['groups', '*', 'addresses', '*', 'city']);
        expect(parseDocumentPath('matrix[][]')).toEqual(['matrix', '*', '*']);
        expect(formatDocumentPath(['addresses', '*', 'city'])).toBe('addresses[].city');
        expect(formatDocumentPath(['matrix', '*', '*'])).toBe('matrix[][]');
        expect(parseDocumentPath('["addresses[]","city"]')).toEqual(['addresses[]', 'city']);
        expect(formatDocumentPath(['addresses[]', 'city'])).toBe('["addresses[]","city"]');
        expect(formatDocumentPath(['literal.dot', '*', 'city'])).toBe('["literal.dot","*","city"]');
        for (const invalid of ['[].city', 'addresses[0].city', 'addresses[city]', 'addresses[].', 'addresses.*.city']) {
            expect(parseDocumentPath(invalid)).withContext(invalid).toBeNull();
        }
    });

    it('saves extraction and restoration as regular rules in both modes', () => {
        for (const mode of ['ENTIRE_DOCUMENT', 'SELECTED_FIELDS'] as const) {
            const editor = new DocumentRulesEditor();
            editor.reset({...detail, documentRules: {mode, fields: []}});
            editor.add();
            editor.fields.at(0).patchValue({sourcePath: 'addresses[].city', targetPath: 'cities'});
            editor.add();
            editor.fields.at(1).patchValue({sourcePath: 'addresses[].city', targetPath: 'addresses[].city'});
            expect(editor.form.valid).toBeTrue();
            expect(editor.value().fields.map(rule => [rule.sourcePath, rule.targetPath])).toEqual([
                [['addresses', '*', 'city'], ['cities']], [['addresses', '*', 'city'], ['addresses', '*', 'city']]
            ]);
            const saved = editor.value();
            editor.reset({...detail, documentRules: saved});
            expect(editor.fields.at(0).controls.sourcePath.value).toBe('addresses[].city');
            expect(editor.value()).toEqual(saved);
            expect(editor.changed).toBeFalse();
        }
    });

    it('validates array target dimensions while allowing traversal in Unwind sources', () => {
        const {editor} = setup();
        editor.add();
        const row = editor.fields.at(0);
        row.patchValue({sourcePath: 'city', targetPath: 'cities[].name'});
        expect(editor.error(0, 'targetPath')).toContain('more arrays');
        row.patchValue({sourcePath: 'addresses[].city', targetPath: 'cities'});
        expect(editor.form.valid).toBeTrue();
        row.controls.targetPath.setValue('locations[].city');
        editor.add();
        editor.fields.at(1).patchValue({sourcePath: 'other', targetPath: 'locations.name'});
        expect(editor.error(1, 'targetPath')).toContain('overlap');
        editor.fields.removeAt(1);
        row.controls.type.setValue('DOCUMENT_UNWIND_FIELD');
        expect(editor.error(0, 'sourcePath')).toBeNull();
        expect(editor.error(0, 'targetPath')).toBeNull();
        row.controls.targetPath.setValue('city');
        expect(editor.form.valid).toBeTrue();
        row.patchValue({type: 'DOCUMENT_CONSTANT', sourcePath: '', targetPath: 'cities[].name', valueType: 'STRING', value: 'Bern'});
        expect(editor.error(0, 'targetPath')).toContain('more arrays');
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
            expect(Array.from(action.options, option => option.value)).toEqual(mode === 'ENTIRE_DOCUMENT' ? ['DOCUMENT_COPY_FIELD', 'DOCUMENT_CONVERT_FIELD', 'DOCUMENT_UNWIND_FIELD', 'DOCUMENT_CONSTANT', 'DOCUMENT_EXCLUDE_FIELD'] : ['DOCUMENT_COPY_FIELD', 'DOCUMENT_CONVERT_FIELD', 'DOCUMENT_UNWIND_FIELD', 'DOCUMENT_CONSTANT']);
            expect(view.querySelector<HTMLInputElement>('input[formControlName="targetPath"]').readOnly).toBeFalse();
            expect(view.querySelector('select[formControlName="targetType"]')).toBeNull();
            expect(editor.form.valid).toBeTrue();
            action.value = 'DOCUMENT_CONVERT_FIELD';
            action.dispatchEvent(new Event('change'));
            fixture.detectChanges();
            expect(editor.form.valid).toBeFalse();
            expect(view.textContent).not.toContain('Choose a target type for Convert');
            const targetType = view.querySelector<HTMLSelectElement>('select[formControlName="targetType"]');
            expect(targetType.selectedOptions[0].text).toBe('Select type');
            expect(targetType.selectedOptions[0].hidden).toBeTrue();
            expect(targetType.selectedOptions[0].disabled).toBeTrue();
            expect(editor.fields.at(0).controls.targetType.value).toBeNull();
            expect(Array.from(targetType.options).filter(option => !option.hidden).map(option => option.text)).toEqual(editor.targetTypes('DOCUMENT_CONVERT_FIELD'));
            editor.fields.at(0).patchValue({sourcePath: 'amount', targetPath: 'payment.total', targetType: 'INTEGER'});
            expect(editor.form.valid).toBeTrue();
            expect(editor.value().fields[0].type).toBe('DOCUMENT_CONVERT_FIELD');
            expect(editor.value().fields[0].targetPath).toEqual(['payment', 'total']);
            action.value = 'DOCUMENT_COPY_FIELD';
            action.dispatchEvent(new Event('change'));
            fixture.detectChanges();
            expect(editor.value().fields[0].targetType).toBeNull();
        }
    });

    it('edits and round trips optional Copy and Convert defaults in both modes', () => {
        const {editor, fixture, view} = setup();
        for (const mode of ['ENTIRE_DOCUMENT', 'SELECTED_FIELDS'] as const) {
            for (const action of ['DOCUMENT_COPY_FIELD', 'DOCUMENT_CONVERT_FIELD'] as const) {
                editor.reset(detail);
                editor.form.controls.mode.setValue(mode);
                editor.add();
                const row = editor.fields.at(0);
                row.patchValue({type: action, sourcePath: 'profile.status', targetPath: 'status', targetType: action === 'DOCUMENT_CONVERT_FIELD' ? 'VARCHAR' : null});
                fixture.detectChanges();
                const checkbox = view.querySelector<HTMLInputElement>('input[formControlName="defaultEnabled"]');
                expect(checkbox.getAttribute('aria-label')).toBe((action === 'DOCUMENT_COPY_FIELD' ? 'Set if missing' : 'Set if failed') + ' for rule 1');
                expect(view.querySelector('[aria-label="Default value for rule 1"]')).toBeNull();
                expect(editor.value().fields[0].defaultValue).toBeUndefined();
                checkbox.click();
                fixture.detectChanges();
                expect(editor.form.valid).toBeFalse();
                const defaultType = view.querySelector<HTMLSelectElement>('select[formControlName="defaultType"]');
                expect(defaultType.selectedOptions[0].text).toBe('Select type');
                expect(defaultType.selectedOptions[0].disabled).toBeTrue();
                expect(defaultType.selectedOptions[0].hidden).toBeTrue();
                expect(defaultType.classList.contains('is-invalid')).toBeTrue();
                const pendingValue = view.querySelector<HTMLInputElement>('input[aria-label="Default value for rule 1"]');
                expect(pendingValue.placeholder).toBe('');
                expect(pendingValue.getAttribute('aria-required')).toBe('true');
                expect(Math.abs(pendingValue.getBoundingClientRect().top - defaultType.getBoundingClientRect().top)).toBeLessThan(1);
                expect(pendingValue.getBoundingClientRect().left).toBeGreaterThan(defaultType.getBoundingClientRect().right);
                defaultType.value = 'STRING';
                defaultType.dispatchEvent(new Event('change'));
                fixture.detectChanges();
                const input = view.querySelector<HTMLInputElement>('input[aria-label="Default value for rule 1"]');
                expect(input.getAttribute('aria-required')).toBe('true');
                expect(input.classList.contains('is-invalid')).toBeTrue();
                expect(view.querySelector('.invalid-feedback:not(.invisible)')).toBeNull();
                const defaults: {type: typeof row.controls.defaultType.value; input: string | null; value: DocumentFieldRule['defaultValue']}[] = [
                    {type: 'STRING', input: 'unknown', value: 'unknown'},
                    {type: 'NUMBER', input: '0', value: 0}, {type: 'NUMBER', input: '42.5', value: 42.5},
                    {type: 'BOOLEAN', input: 'false', value: false}, {type: 'BOOLEAN', input: 'true', value: true},
                    {type: 'NULL', input: null, value: null}
                ];
                for (const value of defaults) {
                    editor.fields.at(0).patchValue({defaultType: value.type, defaultValue: value.input});
                    const saved = editor.value();
                    expect(saved.fields[0].defaultValue).toEqual(value.value);
                    expect(saved.fields[0].type).toBe(action);
                    expect(saved.fields[0].value).toBeUndefined();
                    editor.reset({...detail, documentRules: saved});
                    expect(editor.value()).toEqual(saved);
                    expect(editor.fields.at(0).controls.defaultEnabled.value).toBeTrue();
                    expect(editor.fields.at(0).controls.defaultType.value).toBe(value.type);
                    fixture.detectChanges();
                    const selectedType = view.querySelector<HTMLSelectElement>('[formControlName="defaultType"]');
                    expect(selectedType.selectedOptions[0].text).toBe(value.type[0] + value.type.slice(1).toLowerCase());
                    const selectedRule = view.querySelector<HTMLSelectElement>('[formControlName="type"]');
                    expect(selectedRule.selectedOptions[0].text).toBe(action === 'DOCUMENT_COPY_FIELD' ? 'Copy' : 'Convert');
                    if (value.type === 'BOOLEAN') {
                        expect(view.querySelector<HTMLSelectElement>('[formControlName="defaultValue"]').selectedOptions[0].text).toBe(value.input);
                    }
                    expect(editor.form.valid).toBeTrue();
                    expect(editor.changed).toBeFalse();
                }
            }
        }
    });

    it('displays saved String and Error defaults consistently with their value fields', () => {
        const {editor, fixture, view} = setup();
        editor.reset({...detail, documentRules: {mode: 'ENTIRE_DOCUMENT', fields: [
            {type: 'DOCUMENT_CONVERT_FIELD', sourcePath: ['name'], targetPath: ['name-default'], targetType: 'INTEGER', defaultValue: 'conversion failed'},
            {type: 'DOCUMENT_CONVERT_FIELD', sourcePath: ['name'], targetPath: ['name-error'], targetType: 'INTEGER', errorAsDefault: true}
        ]}});
        fixture.detectChanges();
        const selects = view.querySelectorAll<HTMLSelectElement>('select[formControlName="defaultType"]');
        expect(selects[0].selectedOptions[0].text).toBe('String');
        expect(view.querySelector<HTMLInputElement>('[aria-label="Default value for rule 1"]').value).toBe('conversion failed');
        expect(editor.fields.at(1).controls.defaultType.value).toBe('ERROR');
        expect(selects[1].selectedOptions[0].text).toBe('Error');
        expect(view.querySelector('[aria-label="Default value for rule 2"]')).toBeNull();
        selects[1].value = 'STRING';
        selects[1].dispatchEvent(new Event('change'));
        fixture.detectChanges();
        expect(editor.fields.at(1).controls.defaultType.value).toBe('STRING');
        expect(view.querySelector<HTMLInputElement>('[aria-label="Default value for rule 2"]').placeholder).toBe('Value');
        expect(editor.form.invalid).toBeTrue();
    });

    it('offers Error only for Convert and preserves it across save, reload and cancel', () => {
        const {editor, fixture, view} = setup();
        for (const mode of ['ENTIRE_DOCUMENT', 'SELECTED_FIELDS'] as const) {
            editor.reset({...detail, documentRules: {mode, fields: [{type: 'DOCUMENT_CONVERT_FIELD', sourcePath: ['count'], targetPath: ['count'], targetType: 'INTEGER', defaultValue: 'fallback'}]}});
            fixture.detectChanges();
            const row = editor.fields.at(0);
            const select = view.querySelector<HTMLSelectElement>('[formControlName="defaultType"]');
            expect(Array.from(select.options).some(option => option.value === 'ERROR')).toBeTrue();
            const before = view.querySelector('tbody').getBoundingClientRect();
            const typeWidth = select.getBoundingClientRect().width;
            select.value = 'ERROR';
            select.dispatchEvent(new Event('change'));
            fixture.detectChanges();
            expect(view.querySelector('[aria-label="Default value for rule 1"]')).toBeNull();
            expect(Math.abs(select.getBoundingClientRect().width - typeWidth)).toBeLessThan(1);
            expect(row.controls.defaultValue.value).toBeNull();
            expect(editor.form.valid).toBeTrue();
            expect(editor.changed).toBeTrue();
            expect(Math.abs(view.querySelector('tbody').getBoundingClientRect().height - before.height)).toBeLessThan(1);
            const saved = editor.value();
            expect(saved.fields[0].errorAsDefault).toBeTrue();
            expect(saved.fields[0].defaultValue).toBeUndefined();
            editor.reset({...detail, documentRules: saved});
            fixture.detectChanges();
            expect(editor.fields.at(0).controls.defaultType.value).toBe('ERROR');
            expect(view.querySelector<HTMLSelectElement>('[formControlName="defaultType"]').selectedOptions[0].text).toBe('Error');
            expect(view.querySelector('[aria-label="Default value for rule 1"]')).toBeNull();
            expect(editor.changed).toBeFalse();
            view.querySelector<HTMLInputElement>('[formControlName="defaultEnabled"]').click();
            fixture.detectChanges();
            expect(editor.value().fields[0].errorAsDefault).toBeUndefined();
            expect(editor.value().fields[0].defaultValue).toBeUndefined();
            editor.reset({...detail, documentRules: saved});
            expect(editor.value()).toEqual(saved);
            editor.fields.at(0).controls.defaultType.setValue('STRING');
            editor.changeDefaultType(0);
            expect(editor.form.invalid).toBeTrue();
            expect(editor.value().fields[0].errorAsDefault).toBeUndefined();
            editor.fields.at(0).patchValue({type: 'DOCUMENT_COPY_FIELD', defaultEnabled: true, defaultType: 'STRING', defaultValue: 'fallback'});
            fixture.detectChanges();
            expect(Array.from(view.querySelectorAll<HTMLOptionElement>('[formControlName="defaultType"] option')).some(option => option.value === 'ERROR')).toBeFalse();
            editor.fields.at(0).controls.defaultType.setValue('ERROR');
            expect(editor.form.invalid).toBeTrue();
            expect(editor.value().fields[0].errorAsDefault).toBeUndefined();
        }
    });

    it('keeps default row heights stable before and after entering values and validates after blur', () => {
        const {editor, fixture, view} = setup();
        for (const mode of ['ENTIRE_DOCUMENT', 'SELECTED_FIELDS'] as const) {
            for (const action of ['DOCUMENT_COPY_FIELD', 'DOCUMENT_CONVERT_FIELD'] as const) {
                editor.reset({...detail, documentRules: {mode, fields: []}});
                editor.add();
                const row = editor.fields.at(0);
                row.patchValue({type: action, sourcePath: 'status', targetType: action === 'DOCUMENT_CONVERT_FIELD' ? 'INTEGER' : null});
                fixture.detectChanges();
                const fieldRow = view.querySelector('tbody tr');
                const source = view.querySelector('app-document-source-path input');
                const expectedBottomGap = fieldRow.getBoundingClientRect().bottom - source.getBoundingClientRect().bottom;
                view.querySelector<HTMLInputElement>('input[formControlName="defaultEnabled"]').click();
                fixture.detectChanges();
                const type = view.querySelector<HTMLSelectElement>('select[aria-label="Default type for rule 1"]');
                expect(type.selectedOptions[0].text).toBe('Select type');
                expect(Array.from(type.options).filter(option => !option.hidden).map(option => option.text))
                    .toEqual(action === 'DOCUMENT_CONVERT_FIELD' ? ['String', 'Number', 'Boolean', 'Null', 'Error'] : ['String', 'Number', 'Boolean', 'Null']);
                for (const width of [1200, 800, 500]) {
                    view.style.width = width + 'px';
                    fixture.detectChanges();
                    const cells = Array.from(view.querySelectorAll('tbody tr:first-child td'), cell => cell.getBoundingClientRect().width);
                    const height = fieldRow.getBoundingClientRect().height;
                    const verifySpacing = () => {
                        const controls = view.querySelector('.default-value');
                        const typeControl = controls.querySelector('select');
                        const valueControl = controls.querySelector('[aria-label="Default value for rule 1"]');
                        expect(Math.abs(fieldRow.getBoundingClientRect().bottom - controls.getBoundingClientRect().bottom - expectedBottomGap)).toBeLessThan(1);
                        expect(Math.abs(typeControl.getBoundingClientRect().width - valueControl.getBoundingClientRect().width)).toBeLessThan(1);
                        expect(Math.abs(typeControl.getBoundingClientRect().top - valueControl.getBoundingClientRect().top)).toBeLessThan(1);
                    };
                    verifySpacing();
                    for (const valueType of ['STRING', 'NUMBER', 'BOOLEAN', 'NULL', 'NUMBER', 'NULL', 'STRING']) {
                        type.value = valueType;
                        type.dispatchEvent(new Event('change'));
                        fixture.detectChanges();
                        expect(Math.abs(view.querySelector('tbody tr').getBoundingClientRect().height - height))
                            .withContext(mode + ', ' + action + ', ' + width + ', ' + valueType + ', before entering a value').toBeLessThan(1);
                        verifySpacing();
                        const valueControl = view.querySelector<HTMLElement>('[aria-label="Default value for rule 1"]');
                        valueControl.dispatchEvent(new Event('blur'));
                        fixture.detectChanges();
                        expect(Math.abs(fieldRow.getBoundingClientRect().height - height)).toBeLessThan(1);
                        expect(view.querySelector('.invalid-feedback:not(.invisible)')).toBeNull();
                        expect(valueControl.getAttribute('placeholder')).toBe(['STRING', 'NUMBER'].includes(valueType) ? 'Value' : null);
                        row.controls.defaultValue.setValue(valueType === 'NUMBER' ? '0' : valueType === 'BOOLEAN' ? 'false' : valueType === 'NULL' ? null : 'configured');
                        fixture.detectChanges();
                        expect(editor.form.valid).toBeTrue();
                        verifySpacing();
                        expect(Array.from(view.querySelectorAll('tbody tr:first-child td'), cell => cell.getBoundingClientRect().width)).toEqual(cells);
                        expect(Math.abs(view.querySelector('tbody tr').getBoundingClientRect().height - height))
                            .withContext(mode + ', ' + action + ', ' + width + ', ' + valueType + ', after entering a value').toBeLessThan(1);
                    }
                }
                type.value = 'NUMBER';
                type.dispatchEvent(new Event('change'));
                fixture.detectChanges();
                const widths = Array.from(view.querySelectorAll('tbody tr:first-child td'), cell => cell.getBoundingClientRect().width);
                const input = view.querySelector<HTMLInputElement>('input[aria-label="Default value for rule 1"]');
                input.value = '{}';
                input.dispatchEvent(new Event('input'));
                fixture.detectChanges();
                const invalidHeight = view.querySelector('tbody tr').getBoundingClientRect().height;
                expect(input.classList.contains('is-invalid')).toBeTrue();
                expect(view.querySelector('.invalid-feedback:not(.invisible)')).toBeNull();
                input.dispatchEvent(new Event('blur'));
                fixture.detectChanges();
                expect(tooltipMessages(fixture)).toContain('matching the selected type');
                expect(Math.abs(view.querySelector('tbody tr').getBoundingClientRect().height - invalidHeight)).toBeLessThan(1);
                expect(Array.from(view.querySelectorAll('tbody tr:first-child td'), cell => cell.getBoundingClientRect().width)).toEqual(widths);
                input.value = '42';
                input.dispatchEvent(new Event('input'));
                fixture.detectChanges();
                expect(editor.form.valid).toBeTrue();
                expect(view.querySelector('.invalid-feedback:not(.invisible)')).toBeNull();
            }
        }
    });

    it('disables defaults without submitting their values and hides them for other actions', () => {
        const {editor, fixture, view} = setup();
        editor.add();
        const row = editor.fields.at(0);
        row.patchValue({sourcePath: 'status', defaultEnabled: true, defaultType: 'STRING', defaultValue: 'unknown'});
        fixture.detectChanges();
        view.querySelector<HTMLInputElement>('input[formControlName="defaultEnabled"]').click();
        fixture.detectChanges();
        expect(editor.value().fields[0].defaultValue).toBeUndefined();
        expect(view.querySelector('[aria-label="Default value for rule 1"]')).toBeNull();
        expect(editor.form.valid).toBeTrue();
        row.controls.defaultEnabled.setValue(true);
        for (const type of ['DOCUMENT_UNWIND_FIELD', 'DOCUMENT_CONSTANT', 'DOCUMENT_EXCLUDE_FIELD'] as const) {
            row.controls.type.setValue(type);
            editor.changeRuleType(0);
            fixture.detectChanges();
            expect(view.querySelector('input[formControlName="defaultEnabled"]')).toBeNull();
            expect(view.querySelector('tbody tr td:nth-child(5)').textContent.trim()).toBe('');
            expect(editor.value().fields[0].defaultValue).toBeUndefined();
        }
    });

    it('shows backend scalar validation errors in the Default cell', () => {
        const {editor, fixture, view} = setup();
        editor.form.controls.mode.setValue('SELECTED_FIELDS');
        editor.add();
        editor.fields.at(0).patchValue({type: 'DOCUMENT_CONVERT_FIELD', sourcePath: 'count', targetType: 'INTEGER', defaultEnabled: true, defaultType: 'NUMBER', defaultValue: '1e400'});
        fixture.componentRef.setInput('serverError', {code: 'VALIDATION', fieldErrors: {'rules.0.defaultValue': 'Enter a finite number for Convert.'}});
        fixture.detectChanges();
        expect(tooltipFor(fixture, '[formControlName="defaultValue"]').tooltip).toContain('Enter a finite number for Convert.');
    });

    it('edits constants without a source path in both modes and round trips scalar values', () => {
        const {editor, fixture, view} = setup();
        for (const mode of ['ENTIRE_DOCUMENT', 'SELECTED_FIELDS'] as const) {
            editor.reset(detail);
            editor.form.controls.mode.setValue(mode);
            editor.add();
            const row = editor.fields.at(0);
            row.patchValue({sourcePath: 'oldSource', type: 'DOCUMENT_CONVERT_FIELD', targetType: 'INTEGER'});
            row.controls.type.setValue('DOCUMENT_CONSTANT');
            editor.changeRuleType(0);
            row.patchValue({targetPath: 'metadata.system', valueType: 'STRING', value: 'CRM'});
            fixture.detectChanges();
            expect(view.querySelector('app-document-source-path')).toBeNull();
            expect(view.querySelector('input[formControlName="value"]')).not.toBeNull();
            expect(view.querySelector('textarea')).toBeNull();
            expect(editor.form.valid).toBeTrue();
            expect(editor.value().fields[0]).toEqual({type: 'DOCUMENT_CONSTANT', sourcePath: [], targetPath: ['metadata', 'system'],
                targetType: null, precision: null, scale: null, value: 'CRM'});
            const constants: {type: typeof row.controls.valueType.value; input: string | null; value: DocumentFieldRule['value']}[] = [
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
                fixture.detectChanges();
                expect(view.querySelector<HTMLSelectElement>('[formControlName="type"]').selectedOptions[0].text).toBe('Constant');
                expect(view.querySelector<HTMLSelectElement>('[formControlName="valueType"]').selectedOptions[0].text)
                    .toBe(constant.type[0] + constant.type.slice(1).toLowerCase());
                if (constant.type === 'BOOLEAN') {
                    expect(view.querySelector<HTMLSelectElement>('[formControlName="value"]').selectedOptions[0].text).toBe(constant.input);
                }
                expect(editor.form.valid).toBeTrue();
                expect(editor.changed).toBeFalse();
            }
        }
    });

    it('validates scalar constants and target conflicts and omits constants from other actions', () => {
        const {editor} = setup();
        editor.add();
        const row = editor.fields.at(0);
        row.patchValue({type: 'DOCUMENT_CONSTANT', targetPath: 'metadata.system', valueType: 'NUMBER', value: '{invalid'});
        expect(editor.form.valid).toBeFalse();
        expect(editor.error(0, 'value')).toContain('selected type');
        row.controls.valueType.setValue('NULL');
        editor.changeConstantType(0);
        expect(editor.form.valid).toBeTrue();
        editor.add();
        editor.fields.at(1).patchValue({sourcePath: 'name', targetPath: 'metadata.system'});
        expect(editor.error(1, 'targetPath')).toContain('overlap');
        editor.remove(1);
        row.controls.type.setValue('DOCUMENT_COPY_FIELD');
        editor.changeRuleType(0);
        expect(editor.value().fields[0].value).toBeUndefined();
        expect(editor.form.valid).toBeFalse();
        row.controls.sourcePath.setValue('system');
        expect(editor.form.valid).toBeTrue();
    });

    it('shows both Constant controls immediately, requires a type and value, and preserves explicit null', () => {
        const {editor, fixture, view} = setup();
        editor.add();
        const row = editor.fields.at(0);
        row.patchValue({type: 'DOCUMENT_CONSTANT', targetPath: 'system'});
        fixture.detectChanges();
        const type = view.querySelector<HTMLSelectElement>('select[formControlName="valueType"]');
        expect(Array.from(type.options).filter(option => !option.hidden).map(option => option.text)).toEqual(['String', 'Number', 'Boolean', 'Null']);
        expect(type.selectedOptions[0].text).toBe('Select type');
        expect(type.selectedOptions[0].disabled).toBeTrue();
        expect(type.selectedOptions[0].hidden).toBeTrue();
        expect(row.controls.valueType.value).toBeNull();
        expect(type.classList.contains('is-invalid')).toBeTrue();
        const pendingValue = view.querySelector<HTMLInputElement>('input[formControlName="value"]');
        expect(pendingValue.value).toBe('');
        expect(pendingValue.getAttribute('aria-required')).toBe('true');
        expect(pendingValue.classList.contains('is-invalid')).toBeTrue();
        expect(pendingValue.getBoundingClientRect().top).toBeGreaterThan(type.getBoundingClientRect().bottom);
        expect(editor.form.valid).toBeFalse();
        expect(editor.value().fields[0].value).toBeUndefined();
        expect(JSON.parse(JSON.stringify(editor.value())).fields[0].hasOwnProperty('value')).toBeFalse();
        expect(editor.error(0, 'valueType')).toBe('Choose a type.');
        type.value = 'STRING';
        type.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        const input = view.querySelector<HTMLInputElement>('input[formControlName="value"]');
        expect(input.type).toBe('text');
        expect(input.value).toBe('');
        expect(input.placeholder).toBe('');
        expect(editor.form.valid).toBeFalse();
        expect(editor.error(0, 'value')).toBe('Value is required.');
        row.controls.value.setValue('');
        expect(editor.form.invalid).toBeTrue();
        expect(editor.value().fields[0].value).toBeUndefined();
        row.controls.value.setValue('configured');
        expect(editor.form.valid).toBeTrue();
        expect(editor.value().fields[0].value).toBe('configured');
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
    });

    it('shows the appropriate input and requires an explicit boolean choice', () => {
        const {editor, fixture, view} = setup();
        editor.add();
        const row = editor.fields.at(0);
        row.patchValue({type: 'DOCUMENT_CONSTANT', targetPath: 'enabled'});
        fixture.detectChanges();
        const type = view.querySelector<HTMLSelectElement>('select[formControlName="valueType"]');
        type.value = 'BOOLEAN';
        type.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        const boolean = view.querySelector<HTMLSelectElement>('select[formControlName="value"]');
        expect(boolean.selectedOptions[0].text).toBe('Select a value');
        expect(boolean.classList.contains('is-invalid')).toBeTrue();
        expect(view.querySelector('.invalid-feedback:not(.invisible)')).toBeNull();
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
        editor.fields.at(1).patchValue({type: 'DOCUMENT_CONSTANT', targetPath: 'system', valueType: 'STRING', value: 'configured'});
        fixture.detectChanges();
        const type = view.querySelector<HTMLSelectElement>('select[formControlName="valueType"]');
        const columnWidths = () => Array.from(view.querySelectorAll('th'), column => column.getBoundingClientRect().width);
        for (const width of [1200, 800, 500]) {
            view.style.width = `${width}px`;
            fixture.detectChanges();
            const expected = columnWidths();
            const rowHeight = view.querySelector('tbody:nth-of-type(2) tr').getBoundingClientRect().height;
            const valueWidth = view.querySelector('[aria-label="Constant value for rule 2"]').getBoundingClientRect().width;
            expect(expected.every(column => column > 0)).toBeTrue();
            for (const valueType of ['BOOLEAN', 'NULL', 'NUMBER', 'STRING']) {
                type.value = valueType;
                type.dispatchEvent(new Event('change'));
                editor.fields.at(1).controls.value.setValue(valueType === 'NUMBER' ? '0' : valueType === 'BOOLEAN' ? 'false' : valueType === 'NULL' ? null : 'configured');
                fixture.detectChanges();
                columnWidths().forEach((column, i) => {
                    expect(Math.abs(column - expected[i])).withContext(`${width}px, ${valueType}, column ${i}`).toBeLessThan(1);
                });
                expect(Math.abs(view.querySelector('tbody:nth-of-type(2) tr').getBoundingClientRect().height - rowHeight))
                    .withContext(`${width}px, ${valueType}, row height`).toBeLessThan(1);
                const value = view.querySelector<HTMLInputElement | HTMLSelectElement>('[aria-label="Constant value for rule 2"]');
                if (valueType === 'NULL') {
                    expect((value as HTMLInputElement).disabled).toBeTrue();
                    expect(value.value).toBe('null');
                    expect(editor.value().fields[1].value).toBeNull();
                    expect(view.querySelector<HTMLLabelElement>(`label[for="${value.id}"]`).control).toBe(value);
                }
                if (value) {
                    expect(Math.abs(value.getBoundingClientRect().width - valueWidth))
                        .withContext(`${width}px, ${valueType}, value control`).toBeLessThan(1);
                    expect(value.getBoundingClientRect().top).toBeGreaterThan(type.getBoundingClientRect().bottom);
                    expect(Math.abs(value.getBoundingClientRect().left - type.getBoundingClientRect().left)).toBeLessThan(1);
                    expect(Math.abs(value.getBoundingClientRect().width - type.getBoundingClientRect().width)).toBeLessThan(1);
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
                    ...(mode === 'ENTIRE_DOCUMENT' ? ['DOCUMENT_EXCLUDE_FIELD'] : []), 'DOCUMENT_CONSTANT'];
                for (const rule of actions) {
                    action.value = rule;
                    action.dispatchEvent(new Event('change'));
                    fixture.detectChanges();
                    verifyWidths(rule);
                    if (rule === 'DOCUMENT_CONVERT_FIELD') {
                        editor.fields.at(0).patchValue({targetType: 'DECIMAL', precision: 3, scale: 2});
                        fixture.detectChanges();
                        const height = view.querySelector('tbody tr').getBoundingClientRect().height;
                        editor.fields.at(0).controls.scale.setValue(4);
                        fixture.detectChanges();
                        expect(tooltipMessages(fixture)).toContain('Enter a decimal scale');
                        expect(view.querySelector('[formControlName="scale"]').classList.contains('is-invalid')).toBeTrue();
                        expect(Math.abs(view.querySelector('tbody tr').getBoundingClientRect().height - height)).toBeLessThan(1);
                        verifyWidths('conversion error');
                    }
                    if (rule === 'DOCUMENT_CONSTANT') {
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
                                expect(tooltipMessages(fixture)).toContain('matching the selected type');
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
            action.value = 'DOCUMENT_CONSTANT';
            action.dispatchEvent(new Event('change'));
            editor.fields.at(0).controls.targetPath.setValue('');
            fixture.detectChanges();
            expect(view.querySelectorAll('.invalid-feedback:not(.invisible)').length).toBe(0);
            action.value = rule;
            action.dispatchEvent(new Event('change'));
            fixture.detectChanges();
            const path = view.querySelector<HTMLInputElement>(rule === 'DOCUMENT_EXCLUDE_FIELD'
                ? 'app-document-source-path input' : 'input[formControlName="targetPath"]');
            expect(path.classList.contains('is-invalid')).withContext(rule).toBe(rule !== 'DOCUMENT_UNWIND_FIELD');
            const cell = path.closest('td');
            expect(cell.querySelector('.invalid-feedback:not(.invisible)')).withContext(rule).toBeNull();
            path.value = '[invalid';
            path.dispatchEvent(new Event('input'));
            fixture.detectChanges();
            expect(tooltipMessages(fixture)).withContext(rule).toContain('Enter a valid field path');
            path.value = '';
            path.dispatchEvent(new Event('input'));
        }
    });

    it('accepts deep Unwind paths without error styling or explanation tooltips', fakeAsync(() => {
        for (const fields of [[], [{path: ['persons', '*', 'addresses'], types: ['ARRAY']}]]) {
            const {editor, fixture, view} = setup();
            fixture.componentInstance.schema = {fields, sampledDocuments: 1, truncated: false};
            editor.add();
            const row = editor.fields.at(0);
            row.controls.type.setValue('DOCUMENT_UNWIND_FIELD');
            row.controls.sourcePath.setValue('persons[].addresses');
            fixture.detectChanges();
            const input = view.querySelector<HTMLInputElement>('app-document-source-path input');
            const tooltip = tooltipFor(fixture, 'app-document-source-path input');
            expect(editor.form.valid).toBeTrue();
            expect(row.controls.targetPath.value).toBe('persons[].addresses');
            expect(input.classList.contains('is-invalid')).toBeFalse();
            expect(tooltip.tooltip).toBeNull();
            input.dispatchEvent(new Event('mouseenter'));
            tick(20);
            fixture.detectChanges();
            expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
            input.dispatchEvent(new Event('mouseleave'));
            tick(200);
            fixture.detectChanges();
            expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
            input.dispatchEvent(new Event('focusin'));
            tick(20);
            fixture.detectChanges();
            expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
            row.controls.sourcePath.setValue('persons[].addresses[].city');
            fixture.detectChanges();
            tick(200);
            fixture.detectChanges();
            expect(input.classList.contains('is-invalid')).toBeFalse();
            expect(tooltip.tooltip).toBeNull();
            expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
            expect(row.controls.targetPath.value).toBe('persons[].addresses[].city');
            expect(editor.value().fields[0].sourcePath).toEqual(['persons', '*', 'addresses', '*', 'city']);
            const saved = editor.value();
            editor.reset({...detail, documentRules: saved});
            expect(editor.value()).toEqual(saved);
            expect(editor.changed).toBeFalse();
            fixture.destroy();
        }
    }));

    it('selects a nested Unwind source from discovery and preserves an edited target', () => {
        const {editor, fixture} = setup();
        fixture.componentInstance.schema = {fields: [{path: ['persons', '*', 'addresses'], types: ['ARRAY']}], sampledDocuments: 1, truncated: false};
        editor.add();
        const row = editor.fields.at(0);
        row.controls.type.setValue('DOCUMENT_UNWIND_FIELD');
        fixture.detectChanges();
        const picker = fixture.debugElement.query(By.directive(DocumentSourcePathComponent)).componentInstance as DocumentSourcePathComponent;
        const node = picker.roots[0].children[0].children[0];
        expect(picker.selectable(node)).toBeTrue();
        picker.select(node);
        fixture.detectChanges();
        expect(row.controls.sourcePath.value).toBe('persons[].addresses');
        expect(row.controls.targetPath.value).toBe('persons[].addresses');
        expect(editor.form.valid).toBeTrue();
        row.controls.targetPath.setValue('address');
        row.controls.sourcePath.setValue('persons[].addresses[].city');
        expect(row.controls.targetPath.value).toBe('address');
        expect(editor.value().fields[0].sourcePath).toEqual(['persons', '*', 'addresses', '*', 'city']);
        expect(editor.form.valid).toBeTrue();
    });

    it('passes source-path server errors to the tooltip and suppresses empty-input messages', () => {
        const {editor, fixture} = setup();
        editor.add();
        editor.fields.at(0).patchValue({type: 'DOCUMENT_UNWIND_FIELD', sourcePath: 'people', targetPath: 'person'});
        fixture.componentRef.setInput('serverError', {code: 'VALIDATION', message: 'Invalid rule',
            fieldErrors: {'rules.1.sourcePath': 'The source path is not supported.'}});
        fixture.detectChanges();
        expect(tooltipFor(fixture, 'app-document-source-path input').tooltip).toBe('The source path is not supported.');
        editor.fields.at(0).controls.sourcePath.setValue('');
        fixture.detectChanges();
        expect(tooltipFor(fixture, 'app-document-source-path input').tooltip).toBeNull();
    });

    it('marks missing constant fields as required without rendering required-value messages', () => {
        const {editor, fixture, view} = setup();
        editor.add();
        fixture.detectChanges();
        const action = view.querySelector<HTMLSelectElement>('select[formControlName="type"]');
        action.value = 'DOCUMENT_CONSTANT';
        action.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        expect(view.querySelectorAll('th')[3].textContent.trim()).toBe('Target type');
        expect(action.selectedOptions[0].text).toBe('Constant');
        const type = view.querySelector<HTMLSelectElement>('select[formControlName="valueType"]');
        expect(type.selectedOptions[0].text).toBe('Select type');
        expect(type.classList.contains('is-invalid')).toBeTrue();
        type.value = 'STRING';
        type.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        const target = view.querySelector<HTMLInputElement>('input[formControlName="targetPath"]');
        const value = view.querySelector<HTMLInputElement>('input[formControlName="value"]');
        const label = view.querySelector<HTMLLabelElement>(`label[for="${value.id}"]`);
        expect(label.textContent.trim()).toBe('Value:');
        expect(label.control).toBe(value);
        expect(editor.form.valid).toBeFalse();
        expect(target.classList.contains('is-invalid')).toBeTrue();
        expect(value.classList.contains('is-invalid')).toBeTrue();
        expect(view.querySelectorAll('.invalid-feedback:not(.invisible)').length).toBe(0);
        target.dispatchEvent(new Event('blur'));
        fixture.detectChanges();
        expect(target.classList.contains('is-invalid')).toBeTrue();
        expect(value.classList.contains('is-invalid')).toBeTrue();
        expect(view.querySelector('td:nth-child(3) .invalid-feedback:not(.invisible)')).toBeNull();
        expect(target.placeholder).toBe('Field path');
        expect(view.innerText).not.toContain('Value is required.');
        value.dispatchEvent(new Event('blur'));
        fixture.detectChanges();
        expect(value.classList.contains('is-invalid')).toBeTrue();
        expect(view.textContent).not.toContain('Value is required.');
        target.value = 'system';
        target.dispatchEvent(new Event('input'));
        value.value = 'CRM';
        value.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(editor.form.valid).toBeTrue();
        expect(target.classList.contains('is-invalid')).toBeFalse();
        expect(value.classList.contains('is-invalid')).toBeFalse();
        expect(view.querySelectorAll('.invalid-feedback:not(.invisible)').length).toBe(0);
    });

    it('marks a cleared saved scalar value as required without messages and keeps saving disabled', () => {
        const {editor, fixture, view} = setup();
        for (const mode of ['ENTIRE_DOCUMENT', 'SELECTED_FIELDS'] as const) {
            for (const type of ['DOCUMENT_CONSTANT', 'DOCUMENT_COPY_FIELD', 'DOCUMENT_CONVERT_FIELD'] as const) {
                for (const savedValue of ['configured', 42]) {
                    const constant = type === 'DOCUMENT_CONSTANT';
                    const field = constant ? 'value' : 'defaultValue';
                    const saved = {type, sourcePath: constant ? [] : ['source'], targetPath: ['target'],
                        targetType: type === 'DOCUMENT_CONVERT_FIELD' ? 'INTEGER' : null, [field]: savedValue};
                    editor.reset({...detail, documentRules: {mode, fields: [saved]}});
                    fixture.detectChanges();
                    expect(editor.form.valid).toBeTrue();
                    expect(editor.changed).toBeFalse();
                    const value = view.querySelector<HTMLInputElement>('[formControlName="' + field + '"]');
                    value.value = '';
                    value.dispatchEvent(new Event('input'));
                    value.dispatchEvent(new Event('blur'));
                    fixture.detectChanges();
                    expect(editor.fields.at(0).controls[field].touched).toBeTrue();
                    expect(value.classList.contains('is-invalid')).toBeTrue();
                    expect(value.getAttribute('aria-required')).toBe('true');
                    expect(editor.form.invalid).toBeTrue();
                    expect(editor.changed).toBeTrue();
                    expect(editor.value().fields[0][field]).toBeUndefined();
                    expect(view.querySelector('.invalid-feedback')).toBeNull();
                    expect(view.textContent).not.toContain('Value is required.');
                    value.value = String(savedValue);
                    value.dispatchEvent(new Event('input'));
                    fixture.detectChanges();
                    expect(editor.form.valid).toBeTrue();
                    expect(value.classList.contains('is-invalid')).toBeFalse();
                    expect(editor.changed).toBeFalse();
                }
            }
        }
    });

    it('marks missing scalar values as required without messages and displays explicit null as disabled', () => {
        const {editor, fixture, view} = setup();
        for (const mode of ['ENTIRE_DOCUMENT', 'SELECTED_FIELDS'] as const) {
            for (const type of ['DOCUMENT_CONSTANT', 'DOCUMENT_COPY_FIELD', 'DOCUMENT_CONVERT_FIELD'] as const) {
                for (const valueType of ['STRING', 'NUMBER', 'BOOLEAN'] as const) {
                    editor.reset({...detail, documentRules: {mode, fields: []}});
                    editor.add();
                    const row = editor.fields.at(0);
                    const constant = type === 'DOCUMENT_CONSTANT';
                    const field = constant ? 'value' : 'defaultValue';
                    fixture.componentRef.setInput('serverError', null);
                    row.patchValue({type, sourcePath: 'source', targetPath: 'target', targetType: type === 'DOCUMENT_CONVERT_FIELD' ? 'INTEGER' : null,
                        valueType, value: null, defaultEnabled: !constant, defaultType: valueType, defaultValue: null});
                    fixture.detectChanges();
                    const value = view.querySelector<HTMLInputElement | HTMLSelectElement>('[formControlName="' + field + '"]');
                    expect(value.getAttribute('aria-required')).toBe('true');
                    expect(value.classList.contains('is-invalid')).toBeTrue();
                    expect(editor.form.invalid).toBeTrue();
                    value.dispatchEvent(new Event('blur'));
                    fixture.detectChanges();
                    expect(view.textContent).not.toContain('Value is required.');
                    expect(view.querySelector('.invalid-feedback')).toBeNull();
                    const index = mode === 'ENTIRE_DOCUMENT' ? 1 : 0;
                    fixture.componentRef.setInput('serverError', {code: 'VALIDATION', fieldErrors: {
                        ['rules.' + index + '.' + field]: 'Value is required.'
                    }});
                    fixture.detectChanges();
                    expect(value.classList.contains('is-invalid')).toBeTrue();
                    expect(view.textContent).not.toContain('Value is required.');
                    expect(view.querySelector('.invalid-feedback')).toBeNull();
                    fixture.componentRef.setInput('serverError', null);
                    row.controls[constant ? 'valueType' : 'defaultType'].setValue('NULL');
                    if (constant) {
                        editor.changeConstantType(0);
                    } else {
                        editor.changeDefaultType(0);
                    }
                    fixture.detectChanges();
                    const nullValue = view.querySelector<HTMLInputElement>('[aria-label="' + (constant ? 'Constant' : 'Default') + ' value for rule 1"]');
                    expect(nullValue.value).toBe('null');
                    expect(nullValue.disabled).toBeTrue();
                    expect(nullValue.matches(':disabled')).toBeTrue();
                    expect(editor.form.valid).toBeTrue();
                    expect(editor.value().fields[0][field]).toBeNull();
                }
            }
        }
    });

    it('clears fields and touched state when changing rules in both modes, including saved rows', () => {
        const {editor, fixture, view} = setup();
        const saved = {type: 'DOCUMENT_COPY_FIELD' as const, sourcePath: ['savedSource'], targetPath: ['savedTarget'],
            defaultValue: 'saved default'};
        for (const mode of ['ENTIRE_DOCUMENT', 'SELECTED_FIELDS'] as const) {
            for (const type of ['DOCUMENT_COPY_FIELD', 'DOCUMENT_CONVERT_FIELD', 'DOCUMENT_UNWIND_FIELD',
                'DOCUMENT_CONSTANT', ...(mode === 'ENTIRE_DOCUMENT' ? ['DOCUMENT_EXCLUDE_FIELD'] : [])]) {
                editor.reset({...detail, documentRules: {mode, fields: [saved]}});
                const row = editor.fields.at(0);
                row.patchValue({type: type === 'DOCUMENT_COPY_FIELD' ? 'DOCUMENT_CONVERT_FIELD' : 'DOCUMENT_COPY_FIELD',
                    sourcePath: '[invalid', targetPath: '[invalid', targetType: 'DECIMAL', precision: 3, scale: 4,
                    valueType: 'NUMBER', value: 'invalid', defaultEnabled: true, defaultType: 'BOOLEAN', defaultValue: 'invalid'});
                row.markAllAsTouched();
                fixture.detectChanges();
                expect(tooltipMessages(fixture)).not.toBe('');
                const action = view.querySelector<HTMLSelectElement>('select[formControlName="type"]');
                action.value = type;
                action.dispatchEvent(new Event('change'));
                fixture.detectChanges();
                expect(row.getRawValue()).withContext(mode + ', ' + type).toEqual({
                    sourcePath: '', type: type as typeof row.controls.type.value, targetPath: '', targetType: null,
                    precision: null, scale: null, valueType: null, value: null,
                    defaultEnabled: false, defaultType: null, defaultValue: null
                });
                expect(row.touched).toBeFalse();
                expect(editor.changed).toBeTrue();
                expect(editor.form.invalid).toBeTrue();
                expect(view.querySelectorAll('.invalid-feedback:not(.invisible)').length).toBe(0);
                if (type === 'DOCUMENT_CONSTANT') {
                    const target = view.querySelector<HTMLInputElement>('input[formControlName="targetPath"]');
                    target.value = '[invalid';
                    target.dispatchEvent(new Event('input'));
                    fixture.detectChanges();
                    expect(target.classList.contains('is-invalid')).toBeTrue();
                    expect(view.querySelector('td:nth-child(3) .invalid-feedback:not(.invisible)')).toBeNull();
                    target.dispatchEvent(new Event('blur'));
                    fixture.detectChanges();
                    expect(tooltipFor(fixture, '[formControlName="targetPath"]').tooltip).toContain('Enter a valid field path');
                } else {
                    row.controls.sourcePath.setValue('newSource');
                    expect(row.controls.targetPath.value).toBe(type === 'DOCUMENT_EXCLUDE_FIELD' ? '' : 'newSource');
                }
            }
        }
    });

    it('keeps rows compact when invalid values, blur and hover tooltips change validation feedback', fakeAsync(() => {
        const {editor, fixture, view} = setup();
        for (const mode of ['ENTIRE_DOCUMENT', 'SELECTED_FIELDS'] as const) {
            for (const width of [1200, 800, 500]) {
                for (const type of ['DOCUMENT_CONSTANT', 'DOCUMENT_COPY_FIELD', 'DOCUMENT_CONVERT_FIELD'] as const) {
                    editor.reset({...detail, documentRules: {mode, fields: []}});
                    editor.add();
                    const row = editor.fields.at(0);
                    row.patchValue({type, sourcePath: 'source', targetPath: 'target',
                        targetType: type === 'DOCUMENT_CONVERT_FIELD' ? 'INTEGER' : null, valueType: 'NUMBER', value: '42',
                        defaultEnabled: true, defaultType: 'NUMBER', defaultValue: '42'});
                    view.style.width = width + 'px';
                    fixture.detectChanges();
                    const table = view.querySelector('table');
                    const bounds = table.getBoundingClientRect();
                    const fields = type === 'DOCUMENT_CONSTANT' ? ['targetPath', 'value'] : ['defaultValue'];
                    for (const field of fields) {
                        row.get(field).setValue(field === 'targetPath' ? '[invalid' : 'invalid');
                        fixture.detectChanges();
                        expect(Math.abs(table.getBoundingClientRect().bottom - bounds.bottom)).toBeLessThan(1);
                        const input = view.querySelector<HTMLInputElement>('[formControlName="' + field + '"]');
                        const tooltip = tooltipFor(fixture, '[formControlName="' + field + '"]');
                        expect(input.classList.contains('is-invalid')).toBeTrue();
                        expect(tooltip.tooltip).toBeNull();
                        input.dispatchEvent(new Event('blur'));
                        fixture.detectChanges();
                        expect(tooltip.tooltip).toBeTruthy();
                        input.dispatchEvent(new Event('mouseenter'));
                        tick(20);
                        fixture.detectChanges();
                        const popup = document.body.querySelector<HTMLElement>('[role="tooltip"]');
                        expect(popup.textContent).toContain(tooltip.tooltip as string);
                        expect(view.contains(popup)).toBeFalse();
                        expect(input.getAttribute('aria-describedby')).toBe(popup.id);
                        expect(Math.abs(table.getBoundingClientRect().bottom - bounds.bottom))
                            .withContext(mode + ', ' + width + ', ' + type + ', ' + field).toBeLessThan(1);
                        expect(view.querySelector('.invalid-feedback')).toBeNull();
                        input.dispatchEvent(new Event('mouseleave'));
                        tick(200);
                        fixture.detectChanges();
                        expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
                    }
                }
            }
        }
    }));

    it('opens tooltips on keyboard focus and removes them when the value is corrected', fakeAsync(() => {
        const {editor, fixture, view} = setup();
        editor.add();
        editor.fields.at(0).patchValue({type: 'DOCUMENT_CONSTANT', targetPath: 'target', valueType: 'NUMBER', value: 'invalid'});
        fixture.detectChanges();
        const input = view.querySelector<HTMLInputElement>('[formControlName="value"]');
        const tooltip = tooltipFor(fixture, '[formControlName="value"]');
        expect(tooltip.tooltip).toBeNull();
        input.dispatchEvent(new Event('blur'));
        fixture.detectChanges();
        input.focus({preventScroll: true});
        tick(20);
        fixture.detectChanges();
        const popup = document.body.querySelector('[role="tooltip"]');
        expect(popup.textContent).toContain('matching the selected type');
        expect(input.getAttribute('aria-describedby')).toBe(popup.id);
        input.value = '42';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        tick(200);
        expect(editor.form.valid).toBeTrue();
        expect(input.classList.contains('is-invalid')).toBeFalse();
        expect(tooltip.tooltip).toBeNull();
        expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
        expect(input.hasAttribute('aria-describedby')).toBeFalse();
        input.blur();
        tick(200);
    }));

    it('waits for blur again after changing constant type and clears errors when the value is corrected', () => {
        const {editor, fixture, view} = setup();
        editor.add();
        editor.fields.at(0).patchValue({type: 'DOCUMENT_CONSTANT', targetPath: 'system'});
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
        expect(view.querySelector('.invalid-feedback:not(.invisible)')).toBeNull();
        number.dispatchEvent(new Event('blur'));
        fixture.detectChanges();
        expect(number.classList.contains('is-invalid')).toBeTrue();
        expect(tooltipMessages(fixture)).toContain('matching the selected type');
        type.value = 'STRING';
        type.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        const string = view.querySelector<HTMLInputElement>('input[formControlName="value"]');
        expect(string.classList.contains('is-invalid')).toBeTrue();
        expect(view.querySelector('.invalid-feedback:not(.invisible)')).toBeNull();
        string.value = 'CRM';
        string.dispatchEvent(new Event('input'));
        string.dispatchEvent(new Event('blur'));
        fixture.detectChanges();
        expect(editor.form.valid).toBeTrue();
        expect(view.querySelector('.invalid-feedback:not(.invisible)')).toBeNull();
    });

    it('shows server errors for untouched constant fields in both document modes', () => {
        const {editor, fixture, view} = setup();
        for (const mode of ['ENTIRE_DOCUMENT', 'SELECTED_FIELDS'] as const) {
            editor.reset(detail);
            editor.form.controls.mode.setValue(mode);
            editor.add();
            editor.fields.at(0).patchValue({type: 'DOCUMENT_CONSTANT', targetPath: 'system', valueType: 'STRING', value: 'invalid'});
            const index = mode === 'ENTIRE_DOCUMENT' ? 1 : 0;
            fixture.componentRef.setInput('serverError', {code: 'VALIDATION', message: 'Invalid rule', fieldErrors: {
                [`rules.${index}.targetPath`]: 'Invalid constant target', [`rules.${index}.value`]: 'Invalid constant value'
            }});
            fixture.detectChanges();
            expect(tooltipFor(fixture, '[formControlName="targetPath"]').tooltip).toBe('Invalid constant target');
            expect(tooltipFor(fixture, '[formControlName="value"]').tooltip).toBe('Invalid constant value');
            expect(editor.fields.at(0).controls.value.touched).toBeFalse();
            expect(view.querySelectorAll('.is-invalid').length).toBe(2);
        }
    });

    it('rejects objects, arrays and values that do not match the selected scalar type', () => {
        const {editor} = setup();
        editor.add();
        const row = editor.fields.at(0);
        row.patchValue({type: 'DOCUMENT_CONSTANT', targetPath: 'system'});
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

    it('allows source reuse and parent-child overrides while rejecting duplicate destinations', () => {
        const {editor} = setup();
        editor.add();
        editor.fields.at(0).patchValue({sourcePath: 'address', targetPath: 'profile'});
        editor.add();
        editor.fields.at(1).patchValue({sourcePath: 'address.city', targetPath: 'city'});
        editor.add();
        editor.fields.at(2).patchValue({sourcePath: 'address.city', targetPath: 'otherCity'});
        expect(editor.form.valid).toBeTrue();
        editor.fields.at(2).patchValue({targetPath: 'profile.city'});
        expect(editor.form.valid).toBeTrue();
        editor.fields.at(2).patchValue({targetPath: 'profile'});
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

    it('clears discovery results and cancels pending requests when switching mappings or sources', () => {
        const {fixture} = setup();
        const component = fixture.componentInstance;
        const http = TestBed.inject(HttpTestingController);
        const sources: DocumentSchemaSource[] = [
            {adapterId: 7, mappingId: 31, expectedRevision: 'r1'},
            {adapterId: 7, mappingId: 32, expectedRevision: 'r1'},
            {adapterId: 8, mappingId: 32, expectedRevision: 'r1'},
            {adapterId: 8, sourceEntityId: 30, sourceAllocationId: 60},
            {adapterId: 8, sourceEntityId: 31, sourceAllocationId: 60},
            {adapterId: 8, sourceEntityId: 31, sourceAllocationId: 61},
            {adapterId: 7, sourceEntityId: 31, sourceAllocationId: 61}
        ];
        for (const source of sources) {
            fixture.componentRef.setInput('source', source);
            fixture.detectChanges();
            expect(component.schema).toBeNull();
            component.discover();
            http.expectOne('/api/discoverDocumentMappingSchema').flush({fields: [{path: ['name'], types: ['VARCHAR']}],
                sampledDocuments: 10, truncated: false});
            fixture.detectChanges();
            expect(component.schema.fields.length).toBe(1);
            component.discover();
            const pending = http.expectOne('/api/discoverDocumentMappingSchema');
            fixture.componentRef.setInput('source', sources[(sources.indexOf(source) + 1) % sources.length]);
            fixture.detectChanges();
            expect(pending.cancelled).toBeTrue();
            expect(component.schema).toBeNull();
            expect(component.discovering).toBeFalse();
        }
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
