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
            expect(Array.from(action.options, option => option.value)).toEqual(mode === 'ENTIRE_DOCUMENT' ? ['DOCUMENT_COPY_FIELD', 'DOCUMENT_CONVERT_FIELD', 'DOCUMENT_UNWIND_FIELD', 'DOCUMENT_EXCLUDE_FIELD'] : ['DOCUMENT_COPY_FIELD', 'DOCUMENT_CONVERT_FIELD', 'DOCUMENT_UNWIND_FIELD']);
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
