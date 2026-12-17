import {HttpClientTestingModule, HttpTestingController} from '@angular/common/http/testing';
import {Component, signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {By} from '@angular/platform-browser';
import {provideNoopAnimations} from '@angular/platform-browser/animations';
import {provideRouter, Router} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {of} from 'rxjs';
import {BreadcrumbService} from '../../components/breadcrumb/breadcrumb.service';
import {LeftSidebarService} from '../../components/left-sidebar/left-sidebar.service';
import {DataModel} from '../../models/ui-request.model';
import {CatalogService} from '../../services/catalog.service';
import {WebuiSettingsService} from '../../services/webui-settings.service';
import {DocumentMappingDetailComponent} from './document-mapping-detail.component';
import {DocumentMappingRulesComponent} from './document-mapping-rules.component';
import {MappingUnsavedChangesGuard} from './mapping-unsaved-changes.guard';
import {MappingPreviewDialogComponent} from './mapping-preview-dialog.component';

@Component({standalone: true, template: 'Mapping list'})
class MappingListStubComponent {}

describe('DocumentMappingDetailComponent', () => {
    const detail = {
        availableRules: [{type: 'DOCUMENT_COPY_FIELD', label: 'Copy', supportedTargetTypes: [], supportedDefaultTypes: ['STRING', 'NUMBER', 'BOOLEAN', 'NULL'], supportedConstantTypes: []}, {type: 'DOCUMENT_CONVERT_FIELD', label: 'Convert', supportedTargetTypes: ['BOOLEAN', 'INTEGER', 'BIGINT', 'DECIMAL', 'DOUBLE', 'VARCHAR', 'DATE', 'TIME', 'TIMESTAMP'], supportedDefaultTypes: ['STRING', 'NUMBER', 'BOOLEAN', 'NULL', 'ERROR'], supportedConstantTypes: []},
            {type: 'DOCUMENT_UNWIND_FIELD', label: 'Unwind', supportedTargetTypes: [], supportedDefaultTypes: [], supportedConstantTypes: []}, {type: 'DOCUMENT_CONSTANT', label: 'Constant', supportedTargetTypes: [], supportedDefaultTypes: [], supportedConstantTypes: ['STRING', 'NUMBER', 'BOOLEAN', 'NULL']}, {type: 'DOCUMENT_EXCLUDE_FIELD', label: 'Exclude', supportedTargetTypes: [], supportedDefaultTypes: [], supportedConstantTypes: []}],
        mappingId: 31, mappingName: 'Customer documents', adapterId: 7, adapterName: 'json_source',
        sourceModel: DataModel.DOCUMENT, targetModel: DataModel.DOCUMENT, kind: 'PHYSICAL_TO_LOGICAL', namespaceName: 'reports', logicalCollectionName: 'archive',
        namespaceId: 3, targetEntityId: 70, namespaceCaseSensitive: false,
        physicalSources: [{namespaceName: 'files', physicalName: 'customers.json'}],
        validation: {identifierPattern: '[a-zA-Z_][a-zA-Z0-9_]*', identifierMaxLength: 100, mappingNameMaxLength: 255,
            identifierMessage: 'Use a valid identifier.', mappingNameMessage: 'Enter a mapping name up to 255 characters.'},
        rules: [{type: 'DOCUMENT_COPY_ENTIRE'}], revision: 'original', editable: true, removable: false, removalBlockedReason: 'The source needs one mapping.'
    };
    let http: HttpTestingController;
    let getSnapshot: jasmine.Spy;
    let setBreadcrumbs: jasmine.Spy;
    let sidebar: jasmine.SpyObj<LeftSidebarService>;

    beforeEach(() => {
        getSnapshot = jasmine.createSpy('getSnapshot').and.returnValue(of(null));
        setBreadcrumbs = jasmine.createSpy('setBreadcrumbs');
        sidebar = jasmine.createSpyObj('LeftSidebarService', ['close', 'open', 'setNodes', 'setTopButtons', 'reset']);
        TestBed.configureTestingModule({
            imports: [HttpClientTestingModule],
            providers: [
                provideNoopAnimations(),
                provideRouter([
                    {path: 'views/mappings/source/:sourceAdapterId', component: MappingListStubComponent},
                    {path: 'views/mappings/kind/:kind', component: MappingListStubComponent},
                    {path: 'views/schema-editing/:id/mappings', component: MappingListStubComponent},
                    {path: 'views/mappings/document/:mappingId', component: DocumentMappingDetailComponent,
                        canDeactivate: [MappingUnsavedChangesGuard], runGuardsAndResolvers: 'paramsOrQueryParamsChange'},
                    {path: 'views/adapters/:adapterId/mappings/document/:mappingId', component: DocumentMappingDetailComponent,
                        canDeactivate: [MappingUnsavedChangesGuard], runGuardsAndResolvers: 'paramsOrQueryParamsChange'}
                ]),
                {provide: WebuiSettingsService, useValue: {getConnection: () => '/api'}},
                {provide: CatalogService, useValue: {getSnapshot, listener: signal(null), adapters: signal(new Map()), namespaces: signal(new Map([
                    [1, {id: 1, name: 'public', dataModel: DataModel.RELATIONAL, caseSensitive: false}],
                    [3, {id: 3, name: 'reports', dataModel: DataModel.DOCUMENT, caseSensitive: false}],
                    [4, {id: 4, name: 'analytics', dataModel: DataModel.DOCUMENT, caseSensitive: false}]
                ])),
                    entities: signal(new Map([
                        [70, {id: 70, name: 'archive', namespaceId: 3, dataModel: DataModel.DOCUMENT}],
                        [71, {id: 71, name: 'orders', namespaceId: 3, dataModel: DataModel.DOCUMENT}]
                    ]))}},
                {provide: BreadcrumbService, useValue: {setBreadcrumbs, hide: () => {}}},
                {provide: LeftSidebarService, useValue: sidebar}
            ],
            teardown: {destroyAfterEach: true}
        });
        http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        http.verify();
        TestBed.resetTestingModule();
        // CoreUI appends its animated backdrops to the body, outside the test fixture.
        document.querySelectorAll('.modal-backdrop').forEach(backdrop => backdrop.remove());
    });

    function changeName(harness: RouterTestingHarness, id: string, value: string) {
        const input = harness.routeNativeElement.querySelector<HTMLInputElement>(`#${id}`);
        input.value = value;
        input.dispatchEvent(new Event('input'));
        harness.detectChanges();
    }

    it('previews valid unsaved rules, shows execution errors and preserves the draft', async () => {
        const harness = await RouterTestingHarness.create('/views/mappings/document/31');
        http.expectOne('/api/getMapping').flush(detail);
        flushMappingList();
        harness.detectChanges();
        const component = harness.routeDebugElement.componentInstance as DocumentMappingDetailComponent;
        expect(component.canSaveNames).toBeFalse();
        expect(component.canPreview).toBeTrue();
        component.rules.add();
        component.rules.fields.at(0).patchValue({sourcePath: 'amount', type: 'DOCUMENT_CONVERT_FIELD', targetPath: 'total', targetType: 'INTEGER'});
        harness.detectChanges();
        expect(component.canSaveNames).toBeTrue();
        expect(component.canPreview).toBeTrue();
        component.preview();
        const request = http.expectOne('/api/previewDocumentMapping');
        expect(request.request.body.documentRules).toEqual(component.rules.value());
        expect(request.request.body.mappingId).toBe(31);
        request.flush({code: 'EXECUTION', message: 'Cannot convert amount.', fieldErrors: {total: 'Invalid number.'}},
            {status: 400, statusText: 'Bad Request'});
        harness.detectChanges();
        const dialog = harness.routeDebugElement.query(By.directive(MappingPreviewDialogComponent)).componentInstance as MappingPreviewDialogComponent;
        expect(dialog.visible).toBeTrue();
        expect(dialog.error.message).toBe('Cannot convert amount.');
        expect(dialog.fieldErrors).toEqual(['total: Invalid number.']);
        dialog.close();
        expect(component.rules.changed).toBeTrue();
        expect(component.canSaveNames).toBeTrue();
        http.expectNone('/api/updateDocumentMapping');
        component.rules.fields.at(0).controls.targetPath.setValue('');
        expect(component.canPreview).toBeFalse();
    });

    function collectionName(view: HTMLElement): string {
        return view.querySelector<HTMLInputElement>('#document-mapping-collection-name').value;
    }

    function changeNamespace(harness: RouterTestingHarness, name: string) {
        const select = harness.routeNativeElement.querySelector<HTMLSelectElement>('#document-mapping-namespace');
        select.value = Array.from(select.options).find(option => option.text === name).value;
        select.dispatchEvent(new Event('change'));
        harness.detectChanges();
    }

    function flushMappingList(mappings = [detail]) {
        const request = http.expectOne('/api/getMappings');
        expect(request.request.body).toEqual({});
        request.flush({mappings});
    }

    it('discards an invalid constant edit on the first Cancel click and reloads the saved value', async () => {
        const editorUrl = '/views/mappings/document/31?returnSourceAdapterId=7&returnSourceNamespace=files&returnSourceTable=customers.json';
        const harness = await RouterTestingHarness.create(editorUrl);
        const router = TestBed.inject(Router);
        http.expectOne('/api/getMapping').flush(detail);
        flushMappingList();
        harness.detectChanges();
        const component = harness.routeDebugElement.componentInstance as DocumentMappingDetailComponent;
        component.rules.add();
        component.rules.fields.at(0).patchValue({type: 'DOCUMENT_CONSTANT', targetPath: 'system', valueType: 'STRING', value: 'configured'});
        harness.detectChanges();
        harness.routeNativeElement.querySelector<HTMLButtonElement>('button[type="submit"]').click();
        const saved = {...detail, revision: 'constant-saved', documentRules: component.rules.value()};
        http.expectOne('/api/updateDocumentMapping').flush(saved);
        flushMappingList([saved]);
        harness.detectChanges();

        const value = harness.routeNativeElement.querySelector<HTMLInputElement>('input[aria-label="Constant value for rule 1"]');
        const cancel = harness.routeNativeElement.querySelector<HTMLButtonElement>('.editor-actions button:first-child');
        Object.assign((harness.fixture.nativeElement as HTMLElement).style, {position: 'fixed', inset: '0', overflow: 'auto', background: 'white'});
        cancel.scrollIntoView({block: 'center'});
        value.focus({preventScroll: true});
        value.value = '';
        value.dispatchEvent(new Event('input'));
        harness.detectChanges();
        expect(component.rules.form.invalid).toBeTrue();
        expect(harness.routeNativeElement.querySelector<HTMLButtonElement>('button[type="submit"]').disabled).toBeTrue();
        expect(value.classList.contains('is-invalid')).toBeTrue();
        expect(component.rules.fields.at(0).controls.value.touched).toBeFalse();
        expect(component.rules.changed).toBeTrue();

        cancel.scrollIntoView({block: 'center'});
        const bounds = cancel.getBoundingClientRect();
        const point = {clientX: bounds.left + bounds.width / 2, clientY: bounds.top + bounds.height / 2};
        const down = new MouseEvent('mousedown', {...point, bubbles: true, cancelable: true});
        cancel.dispatchEvent(down);
        expect(down.defaultPrevented).toBeFalse();
        cancel.focus({preventScroll: true});
        harness.detectChanges();
        expect(document.activeElement).toBe(cancel);
        expect(Math.abs(cancel.getBoundingClientRect().top - bounds.top)).toBeLessThan(1);
        expect(value.classList.contains('is-invalid')).toBeTrue();
        expect(harness.routeNativeElement.querySelector('.invalid-feedback')).toBeNull();
        const hit = document.elementFromPoint(point.clientX, point.clientY) as HTMLElement;
        expect(cancel.contains(hit)).withContext(JSON.stringify({hit: hit?.tagName, prevented: down.defaultPrevented,
            before: bounds.toJSON(), after: cancel.getBoundingClientRect().toJSON()})).toBeTrue();
        hit?.dispatchEvent(new MouseEvent('mouseup', {...point, bubbles: true}));
        hit?.click();
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        harness.detectChanges();
        const dialog = harness.routeNativeElement.querySelector('c-modal:not([aria-hidden])');
        expect(dialog).withContext('Cancel must open the discard dialog without a second click.').not.toBeNull();
        if (!dialog) {
            return;
        }
        dialog.querySelector<HTMLButtonElement>('c-modal-footer button:first-child').click();
        await harness.fixture.whenStable();
        expect(router.url).toBe(editorUrl);
        expect(value.value).toBe('');
        expect(component.rules.form.invalid).toBeTrue();
        http.expectNone('/api/updateDocumentMapping');

        cancel.click();
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        harness.detectChanges();
        harness.routeNativeElement.querySelector<HTMLButtonElement>('c-modal:not([aria-hidden]) c-modal-footer button:last-child').click();
        await harness.fixture.whenStable();
        expect(router.url).toBe('/views/mappings/source/7?sourceNamespace=files&sourceTable=customers.json');
        http.expectNone('/api/updateDocumentMapping');
        await harness.navigateByUrl(editorUrl);
        http.expectOne('/api/getMapping').flush(saved);
        flushMappingList([saved]);
        harness.detectChanges();
        expect(harness.routeNativeElement.querySelector<HTMLInputElement>('input[aria-label="Constant value for rule 1"]').value).toBe('configured');
    });

    it('keeps discovered fields after saving and uses the latest revision when discovering again', async () => {
        const harness = await RouterTestingHarness.create('/views/mappings/document/31');
        http.expectOne('/api/getMapping').flush(detail);
        flushMappingList();
        harness.detectChanges();
        const component = harness.routeDebugElement.componentInstance as DocumentMappingDetailComponent;
        const rules = harness.routeDebugElement.query(By.directive(DocumentMappingRulesComponent)).componentInstance as DocumentMappingRulesComponent;
        rules.discover();
        const discovery = http.expectOne('/api/discoverDocumentMappingSchema');
        expect(discovery.request.body).toEqual({adapterId: 7, mappingId: 31, expectedRevision: 'original', sampleSize: 10});
        discovery.flush({fields: [{path: ['name'], types: ['VARCHAR']}], sampledDocuments: 10, truncated: false});
        harness.detectChanges();
        const schema = rules.schema;
        component.rules.add();
        component.rules.fields.at(0).controls.sourcePath.setValue('name');
        harness.detectChanges();
        harness.routeNativeElement.querySelector<HTMLButtonElement>('button[type="submit"]').click();
        const saved = {...detail, revision: 'saved', documentRules: component.rules.value()};
        http.expectOne('/api/updateDocumentMapping').flush(saved);
        flushMappingList([saved]);
        harness.detectChanges();
        expect(harness.routeDebugElement.query(By.directive(DocumentMappingRulesComponent)).componentInstance).toBe(rules);
        expect(rules.schema).toBe(schema);
        http.expectNone('/api/discoverDocumentMappingSchema');
        rules.discover();
        const refresh = http.expectOne('/api/discoverDocumentMappingSchema');
        expect(refresh.request.body).toEqual({adapterId: 7, mappingId: 31, expectedRevision: 'saved', sampleSize: 10});
        refresh.flush({fields: [{path: ['name'], types: ['VARCHAR']}, {path: ['age'], types: ['INTEGER']}],
            sampledDocuments: 10, truncated: false});
        harness.detectChanges();
        expect(rules.schema.fields.length).toBe(2);
    });

    it('saves output options without a name change and restores the saved checkbox state', async () => {
        const harness = await RouterTestingHarness.create('/views/mappings/document/31');
        http.expectOne('/api/getMapping').flush(detail);
        flushMappingList();
        harness.detectChanges();
        const component = harness.routeDebugElement.componentInstance as DocumentMappingDetailComponent;
        const checkbox = () => harness.routeNativeElement.querySelector<HTMLInputElement>('[formControlName="includeEmptyDocuments"]');
        expect(checkbox().checked).toBeTrue();
        checkbox().click();
        harness.detectChanges();
        expect(component.canSaveNames).toBeTrue();
        component.saveNames();
        const request = http.expectOne('/api/updateDocumentMapping');
        expect(request.request.body.documentRules.includeEmptyDocuments).toBeFalse();
        const saved = {...detail, revision: 'output-options-saved', documentRules: request.request.body.documentRules};
        request.flush(saved);
        flushMappingList([saved]);
        harness.detectChanges();
        expect(checkbox().checked).toBeFalse();
        expect(component.rules.changed).toBeFalse();
        expect(component.canSaveNames).toBeFalse();
    });

    it('saves manual field rules without requiring a name change and restores the saved rules', async () => {
        const harness = await RouterTestingHarness.create('/views/mappings/document/31');
        http.expectOne('/api/getMapping').flush(detail);
        flushMappingList();
        harness.detectChanges();
        const component = harness.routeDebugElement.componentInstance as DocumentMappingDetailComponent;
        component.rules.add();
        component.rules.fields.at(0).patchValue({sourcePath: 'customer.name', type: 'DOCUMENT_COPY_FIELD', targetPath: 'buyer.fullName'});
        component.rules.add();
        component.rules.fields.at(1).patchValue({sourcePath: 'amount', type: 'DOCUMENT_CONVERT_FIELD', targetPath: 'payment.total', targetType: 'INTEGER', defaultEnabled: true, defaultType: 'NUMBER', defaultValue: '0'});
        component.rules.add();
        const constant = component.rules.fields.at(2);
        constant.patchValue({type: 'DOCUMENT_CONSTANT', targetPath: 'system', valueType: 'STRING'});
        harness.detectChanges();
        expect(constant.controls.value.touched).toBeFalse();
        expect(component.canSaveNames).toBeFalse();
        component.saveNames();
        http.expectNone('/api/updateDocumentMapping');
        constant.controls.value.setValue('CRM');
        component.rules.add();
        component.rules.fields.at(3).patchValue({type: 'DOCUMENT_COPY_FIELD', sourcePath: 'status', defaultEnabled: true, defaultType: 'STRING', defaultValue: 'unknown'});
        harness.detectChanges();
        expect(component.canSaveNames).toBeTrue();
        const documentRules = component.rules.value();
        component.saveNames();
        const request = http.expectOne('/api/updateDocumentMapping');
        expect(request.request.body.documentRules).toEqual(documentRules);
        expect(request.request.body.documentRules.fields.map(field => field.type)).toEqual(['DOCUMENT_COPY_FIELD', 'DOCUMENT_CONVERT_FIELD', 'DOCUMENT_CONSTANT', 'DOCUMENT_COPY_FIELD']);
        request.flush({...detail, revision: 'rules-saved', documentRules});
        flushMappingList();
        harness.detectChanges();
        expect(component.rules.value()).toEqual(documentRules);
        expect(component.rules.changed).toBeFalse();
        expect(component.canSaveNames).toBeFalse();
        expect(harness.routeNativeElement.querySelector<HTMLInputElement>('input[aria-label="Source path for rule 1"]').value).toBe('customer.name');
        expect(component.canDeactivate()).toBeTrue();
    });

    it('shows the source, collection and one entire-document rule without a column editor', async () => {
        const harness = await RouterTestingHarness.create('/views/mappings/document/31');
        const request = http.expectOne('/api/getMapping');
        expect(request.request.body).toEqual({mappingId: 31});
        request.flush(detail);
        flushMappingList();
        harness.detectChanges();

        const view = harness.routeNativeElement;
        expect(view.querySelector('h1').textContent).toBe('Edit Mapping');
        expect(view.querySelector('c-card-header').textContent).toContain('Customer documents');
        expect(view.querySelector('[aria-labelledby="document-mapping-source"]').textContent).toContain('customers.json');
        const namespace = view.querySelector<HTMLSelectElement>('#document-mapping-namespace');
        expect(namespace.disabled).toBeFalse();
        expect(Array.from(namespace.options, option => option.text)).toEqual(['analytics', 'reports']);
        expect(namespace.selectedOptions[0].text).toBe('reports');
        expect(collectionName(view)).toBe('archive');
        expect(view.querySelector('#document-shared-target-info')).toBeNull();
        const mode = view.querySelector<HTMLInputElement>('input[value="ENTIRE_DOCUMENT"]');
        expect(mode.checked).toBeTrue();
        expect(mode.matches(':disabled')).toBeFalse();
        expect(view.querySelector('table')).toBeNull();
    });

    it('uses the general mapping breadcrumbs and groups document and relational mappings in the sidebar', async () => {
        const harness = await RouterTestingHarness.create('/views/mappings/document/31');
        http.expectOne('/api/getMapping').flush(detail);
        flushMappingList([detail, {...detail, mappingId: 32, mappingName: 'Orders',
            sourceModel: DataModel.RELATIONAL, targetModel: DataModel.RELATIONAL}]);
        harness.detectChanges();

        const breadcrumbs = setBreadcrumbs.calls.mostRecent().args[0];
        expect(breadcrumbs.map(item => item.name)).toEqual(['Mappings', 'Physical to Logical', 'Edit Mapping']);
        expect(breadcrumbs[0].routerLink).toEqual(['/views/mappings']);
        expect(breadcrumbs[1].routerLink).toEqual(['/views/mappings/kind', 'PHYSICAL_TO_LOGICAL']);
        const [kindNode] = sidebar.setNodes.calls.mostRecent().args[0];
        expect(sidebar.open).toHaveBeenCalled();
        expect(kindNode.name).toBe('Physical to Logical');
        expect(kindNode.children.map(node => node.name)).toEqual(['Customer documents', 'Orders']);
        expect(kindNode.children[0].cssClass).toBe('node-content-wrapper-active');

        const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
        kindNode.action(null, null, null);
        kindNode.children[0].action(null, null, null);
        kindNode.children[1].action(null, null, null);
        expect(navigate.calls.allArgs()).toEqual([
            [['/views/mappings/kind', 'PHYSICAL_TO_LOGICAL']],
            [['/views/mappings', 'document', 31]],
            [['/views/mappings', 32, 'edit']]
        ]);
        harness.fixture.destroy();
        expect(sidebar.close).toHaveBeenCalledTimes(1);
    });

    it('keeps adapter breadcrumbs and highlights the current mapping in the sidebar', async () => {
        const harness = await RouterTestingHarness.create('/views/adapters/7/mappings/document/31');
        const request = http.expectOne('/api/getAdapterMapping');
        expect(request.request.body).toEqual({adapterId: 7, mappingId: 31});
        request.flush(detail);
        flushMappingList();
        const summariesRequest = http.expectOne('/api/getAdapterMappings');
        expect(summariesRequest.request.body).toEqual({adapterIds: [7]});
        summariesRequest.flush({adapters: [{adapterId: 7, adapterName: 'json_source', mappings: [detail,
            {...detail, mappingId: 32, mappingName: 'Second mapping'}]}]});
        harness.detectChanges();

        const breadcrumbs = setBreadcrumbs.calls.mostRecent().args[0];
        expect(breadcrumbs.map(item => item.name)).toEqual(['Adapters', 'json_source Mappings', 'Edit Mapping']);
        expect(breadcrumbs[1].routerLink).toEqual(['/views/adapters', 7, 'mappings', 'list']);
        const [adapterNode] = sidebar.setNodes.calls.mostRecent().args[0];
        expect(sidebar.open).toHaveBeenCalled();
        expect(adapterNode.name).toBe('json_source');
        expect(adapterNode.children.map(node => node.name)).toEqual(['Customer documents', 'Second mapping']);
        expect(adapterNode.children[0].cssClass).toBe('node-content-wrapper-active');
        const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
        adapterNode.children[1].action(null, null, null);
        expect(navigate).toHaveBeenCalledWith(['/views/adapters', 7, 'mappings', 'document', 32]);
        harness.fixture.destroy();
        expect(sidebar.close).toHaveBeenCalledTimes(1);
    });

    it('shows load errors and retries the same mapping', async () => {
        const harness = await RouterTestingHarness.create('/views/mappings/document/31');
        http.expectOne('/api/getMapping').flush({message: 'Mapping unavailable.'}, {status: 404, statusText: 'Not Found'});
        flushMappingList([]);
        harness.detectChanges();
        expect(harness.routeNativeElement.querySelector('[role="alert"]').textContent).toContain('Mapping unavailable.');

        harness.routeNativeElement.querySelector('button').click();
        await Promise.resolve();
        http.expectOne('/api/getMapping').flush(detail);
        flushMappingList();
        harness.detectChanges();

        expect(harness.routeNativeElement.textContent).toContain('All source fields are retained unless explicitly excluded.');
    });

    it('saves both names with the current revision and displays the accepted names', async () => {
        const harness = await RouterTestingHarness.create('/views/mappings/document/31');
        http.expectOne('/api/getMapping').flush(detail);
        flushMappingList([detail, {...detail, mappingId: 32, adapterId: 8, mappingName: 'Orders'}]);
        harness.detectChanges();
        const view = harness.routeNativeElement;

        view.querySelector('button').click();
        harness.detectChanges();
        expect(view.querySelector<HTMLInputElement>('#document-mapping-name').value).toBe('Customer documents');
        expect(view.querySelector<HTMLInputElement>('#document-mapping-collection-name').value).toBe('archive');
        const save = view.querySelector<HTMLButtonElement>('button[type="submit"]');
        expect(save.disabled).toBeTrue();
        changeName(harness, 'document-mapping-name', '  ORDERS  ');
        expect(view.querySelector('#document-mapping-name-error').textContent).toContain('A mapping with this name already exists.');
        expect(view.querySelector<HTMLButtonElement>('.mapping-name-input button').disabled).toBeTrue();
        expect(save.disabled).toBeTrue();
        changeName(harness, 'document-mapping-name', 'a'.repeat(256));
        expect(view.querySelector('#document-mapping-name-error').textContent).toContain('Enter a mapping name up to 255 characters.');
        changeName(harness, 'document-mapping-name', '  Archived customers ');
        expect(view.querySelector('#document-mapping-name-error')).toBeNull();
        expect(save.disabled).toBeFalse();
        changeName(harness, 'document-mapping-collection-name', 'Orders');
        expect(view.querySelector('#document-mapping-collection-name-error').textContent)
            .toContain('An entity with this name already exists in the namespace.');
        expect(save.disabled).toBeTrue();
        save.click();
        http.expectNone('/api/updateDocumentMapping');
        changeName(harness, 'document-mapping-collection-name', ' Customer_Archive ');
        expect(view.querySelector('#document-mapping-collection-name-error')).toBeNull();
        save.click();
        harness.detectChanges();

        const request = http.expectOne('/api/updateDocumentMapping');
        expect(request.request.body).toEqual({adapterId: 7, mappingId: 31, expectedRevision: 'original',
            mappingName: 'Archived customers', logicalCollectionName: 'Customer_Archive', targetNamespaceId: 3});
        request.flush({...detail, revision: 'saved', mappingName: 'Archived customers', logicalCollectionName: 'customer_archive'});
        flushMappingList([{...detail, mappingName: 'Archived customers'}]);
        harness.detectChanges();

        expect(view.querySelector('#document-mapping-name')).toBeNull();
        expect(view.querySelector('c-card-header').textContent).toContain('Archived customers');
        expect(collectionName(view)).toBe('customer_archive');
        expect(view.textContent).toContain('All source fields are retained unless explicitly excluded.');
        expect(sidebar.setNodes.calls.mostRecent().args[0][0].children[0].name).toBe('Archived customers');
        expect(getSnapshot).toHaveBeenCalledTimes(1);
    });

    it('displays the saved namespace rather than the first available namespace', async () => {
        const harness = await RouterTestingHarness.create('/views/mappings/document/31');
        http.expectOne('/api/getMapping').flush({...detail, namespaceId: 4, namespaceName: 'analytics'});
        flushMappingList();
        harness.detectChanges();
        const component = harness.routeDebugElement.componentInstance as DocumentMappingDetailComponent;
        expect(component.names.controls.targetNamespaceId.value).toBe(4);
        expect(harness.routeNativeElement.querySelector<HTMLSelectElement>('#document-mapping-namespace').selectedOptions[0].text).toBe('analytics');
    });

    it('checks the collection name in the selected namespace', async () => {
        const harness = await RouterTestingHarness.create('/views/mappings/document/31');
        http.expectOne('/api/getMapping').flush(detail);
        flushMappingList();
        harness.detectChanges();
        const view = harness.routeNativeElement;
        const save = view.querySelector<HTMLButtonElement>('button[type="submit"]');

        changeName(harness, 'document-mapping-collection-name', 'orders');
        expect(view.querySelector('#document-mapping-collection-name-error').textContent)
            .toContain('An entity with this name already exists in the namespace.');
        expect(save.disabled).toBeTrue();
        changeNamespace(harness, 'analytics');
        expect(view.querySelector('#document-mapping-collection-name-error')).toBeNull();
        expect(save.disabled).toBeFalse();
        changeNamespace(harness, 'reports');
        expect(save.disabled).toBeTrue();
    });

    it('shows field validation and reloads saved names after a revision conflict', async () => {
        const harness = await RouterTestingHarness.create('/views/mappings/document/31');
        http.expectOne('/api/getMapping').flush(detail);
        flushMappingList();
        harness.detectChanges();
        const view = harness.routeNativeElement;
        view.querySelector('button').click();
        harness.detectChanges();
        changeName(harness, 'document-mapping-collection-name', 'duplicate');
        const save = view.querySelector<HTMLButtonElement>('button[type="submit"]');

        save.click();
        http.expectOne('/api/updateDocumentMapping').flush({code: 'VALIDATION', message: 'Fix the collection name.',
            fieldErrors: {logicalCollectionName: 'This name is already in use.'}}, {status: 400, statusText: 'Bad Request'});
        harness.detectChanges();
        expect(view.querySelector('#document-mapping-collection-name-error').textContent).toContain('This name is already in use.');
        expect(view.querySelector<HTMLInputElement>('#document-mapping-collection-name').value).toBe('duplicate');

        changeName(harness, 'document-mapping-collection-name', 'customer_archive');
        save.click();
        http.expectOne('/api/updateDocumentMapping').flush({code: 'REVISION', message: 'The mapping changed.'}, {status: 409, statusText: 'Conflict'});
        harness.detectChanges();
        const alert = view.querySelector('#document-mapping-save-error');
        expect(alert.textContent).toContain('The mapping changed.');
        expect(save.disabled).toBeTrue();
        expect(collectionName(view)).toBe('customer_archive');

        alert.querySelector('button').click();
        harness.detectChanges();
        view.querySelector<HTMLButtonElement>('c-modal:not([aria-hidden]) c-modal-footer button:last-child').click();
        await Promise.resolve();
        http.expectOne('/api/getMapping').flush({...detail, revision: 'other', mappingName: 'Other change', logicalCollectionName: 'other_archive'});
        flushMappingList([{...detail, mappingName: 'Other change'}]);
        harness.detectChanges();
        expect(view.querySelector('#document-mapping-name')).toBeNull();
        expect(view.querySelector('c-card-header').textContent).toContain('Other change');
        expect(collectionName(view)).toBe('other_archive');
        http.expectNone('/api/updateDocumentMapping');
    });

    it('links from a shared document mapping to the target collection Mappings tab', async () => {
        const harness = await RouterTestingHarness.create('/views/mappings/document/31');
        http.expectOne('/api/getMapping').flush({...detail, fixedTargetEntityId: detail.targetEntityId});
        flushMappingList();
        harness.detectChanges();

        const view = harness.routeNativeElement;
        const link = view.querySelector<HTMLAnchorElement>('.shared-target-info a');
        expect(view.querySelector('#document-shared-target-info')).toBeNull();
        expect(view.querySelector<HTMLSelectElement>('#document-mapping-namespace').disabled).toBeTrue();
        expect(view.querySelector<HTMLInputElement>('#document-mapping-collection-name').disabled).toBeTrue();
        expect(view.querySelector<HTMLInputElement>('input[value="ENTIRE_DOCUMENT"]').matches(':disabled')).toBeTrue();
        expect(link.textContent.trim()).toBe('View all sources for this target');
        expect(link.getAttribute('href')).toBe('/views/schema-editing/reports.archive/mappings');
        link.click();
        await harness.fixture.whenStable();
        expect(TestBed.inject(Router).url).toBe('/views/schema-editing/reports.archive/mappings');
    });

    it('stays open after a namespace move and returns to the moved collection only on Cancel', async () => {
        const editorUrl = '/views/mappings/document/31?returnTargetEntityId=70';
        const harness = await RouterTestingHarness.create(editorUrl);
        const router = TestBed.inject(Router);
        http.expectOne('/api/getMapping').flush(detail);
        flushMappingList();
        harness.detectChanges();

        harness.routeNativeElement.querySelector<HTMLButtonElement>('.editor-actions button:first-child').click();
        await harness.fixture.whenStable();
        expect(router.url).toBe('/views/schema-editing/reports.archive/mappings');

        await harness.navigateByUrl(editorUrl);
        http.expectOne('/api/getMapping').flush(detail);
        flushMappingList();
        harness.detectChanges();
        changeNamespace(harness, 'analytics');
        harness.routeNativeElement.querySelector<HTMLButtonElement>('button[type="submit"]').click();
        const saved = {...detail, namespaceId: 4, namespaceName: 'analytics', revision: 'updated'};
        const request = http.expectOne('/api/updateDocumentMapping');
        expect(request.request.body).toEqual({adapterId: 7, mappingId: 31, expectedRevision: 'original',
            mappingName: 'Customer documents', logicalCollectionName: 'archive', targetNamespaceId: 4});
        request.flush(saved);
        flushMappingList([saved]);
        await harness.fixture.whenStable();

        expect(getSnapshot).toHaveBeenCalledTimes(1);
        expect(router.url).toBe(editorUrl);
        const component = harness.routeDebugElement.componentInstance as DocumentMappingDetailComponent;
        expect(component.detail.revision).toBe('updated');
        changeName(harness, 'document-mapping-collection-name', 'archive_final');
        component.saveNames();
        const secondSave = http.expectOne('/api/updateDocumentMapping');
        expect(secondSave.request.body.expectedRevision).toBe('updated');
        const updated = {...saved, logicalCollectionName: 'archive_final', revision: 'updated-again'};
        secondSave.flush(updated);
        flushMappingList([updated]);
        harness.detectChanges();
        expect(router.url).toBe(editorUrl);
        expect(component.canDeactivate()).toBeTrue();
        component.cancel();
        await harness.fixture.whenStable();
        expect(router.url).toBe('/views/schema-editing/analytics.archive_final/mappings');
    });

    for (const context of [
        {name: 'global', url: '/views/mappings/document/31', adapter: false},
        {name: 'kind list', url: '/views/mappings/document/31?returnKind=PHYSICAL_TO_LOGICAL', adapter: false},
        {name: 'source', url: '/views/mappings/document/31?returnSourceAdapterId=7&returnSourceNamespace=files&returnSourceTable=customers.json', adapter: false},
        {name: 'adapter', url: '/views/adapters/7/mappings/document/31', adapter: true}
    ]) {
        it('keeps the ' + context.name + ' editor open for consecutive saves using the latest revision', async () => {
            const harness = await RouterTestingHarness.create(context.url);
            http.expectOne(context.adapter ? '/api/getAdapterMapping' : '/api/getMapping').flush(detail);
            flushMappingList();
            if (context.adapter) {
                http.expectOne('/api/getAdapterMappings').flush({adapters: [{adapterId: 7, adapterName: 'json_source', mappings: [detail]}]});
            }
            harness.detectChanges();
            const component = harness.routeDebugElement.componentInstance as DocumentMappingDetailComponent;
            for (const [index, revision] of ['first', 'second'].entries()) {
                changeName(harness, 'document-mapping-collection-name', 'archive_' + revision);
                expect(component.canSaveNames).toBeTrue();
                component.saveNames();
                const request = http.expectOne('/api/updateDocumentMapping');
                expect(request.request.body.expectedRevision).toBe(index === 0 ? 'original' : 'first');
                const saved = {...detail, logicalCollectionName: 'archive_' + revision, revision};
                request.flush(saved);
                flushMappingList([saved]);
                if (context.adapter) {
                    http.expectOne('/api/getAdapterMappings').flush({adapters: [{adapterId: 7, adapterName: 'json_source', mappings: [saved]}]});
                }
                await harness.fixture.whenStable();
                harness.detectChanges();
                expect(TestBed.inject(Router).url).toBe(context.url);
                expect(harness.routeDebugElement.componentInstance).toBe(component);
                expect(component.canDeactivate()).toBeTrue();
                expect(component.canSaveNames).toBeFalse();
                expect(component.detail.revision).toBe(revision);
            }
            expect(getSnapshot).toHaveBeenCalledTimes(2);
            if (context.name === 'kind list') {
                const navigate = spyOn(TestBed.inject(Router), 'navigate').and.callThrough();
                sidebar.setNodes.calls.mostRecent().args[0][0].children[0].action(null, null, null);
                expect(navigate).toHaveBeenCalledWith(['/views/mappings', 'document', 31], {queryParams: {returnKind: 'PHYSICAL_TO_LOGICAL'}});
                await harness.fixture.whenStable();
                expect(component.backLink).toEqual(['/views/mappings/kind', 'PHYSICAL_TO_LOGICAL']);
                component.cancel();
                await harness.fixture.whenStable();
                expect(TestBed.inject(Router).url).toBe('/views/mappings/kind/PHYSICAL_TO_LOGICAL');
            }
        });
    }

    it('hides renaming for read-only document mappings', async () => {
        const harness = await RouterTestingHarness.create('/views/mappings/document/31');
        http.expectOne('/api/getMapping').flush({...detail, editable: false, readOnlyReason: 'This mapping is read-only.'});
        flushMappingList([{...detail, editable: false}]);
        harness.detectChanges();

        expect(harness.routeNativeElement.querySelector('[aria-label="Rename mapping"]')).toBeNull();
        expect(harness.routeNativeElement.querySelector<HTMLSelectElement>('#document-mapping-namespace').disabled).toBeTrue();
        expect(harness.routeNativeElement.querySelector('button[type="submit"]')).toBeNull();
        expect(harness.routeNativeElement.textContent).toContain('This mapping is read-only.');
        expect(setBreadcrumbs.calls.mostRecent().args[0].map(item => item.name)).toEqual(['Mappings', 'Physical to Logical', 'Mapping Details']);
    });

    it('cancels a switch to another mapping when keeping edits, then returns to the source list when discarding', async () => {
        const harness = await RouterTestingHarness.create('/views/mappings/document/31?returnSourceAdapterId=7&returnSourceNamespace=files&returnSourceTable=customers.json');
        const router = TestBed.inject(Router);
        const initialUrl = router.url;
        http.expectOne('/api/getMapping').flush({...detail, removable: true, removalBlockedReason: null});
        flushMappingList([detail, {...detail, mappingId: 32, mappingName: 'Different collection',
            physicalSources: [{namespaceName: 'files', physicalName: 'orders.json'}]}]);
        harness.detectChanges();
        expect(sidebar.setNodes.calls.mostRecent().args[0][0].children.map(node => node.name)).toEqual(['Customer documents']);
        const actions = Array.from(harness.routeNativeElement.querySelectorAll<HTMLButtonElement>('.editor-actions button'));
        expect(actions.map(button => button.textContent.trim())).toEqual(['Cancel', 'Preview', 'Save']);
        changeNamespace(harness, 'analytics');
        const switchMapping = router.navigateByUrl('/views/mappings/document/32');
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        harness.detectChanges();
        harness.routeNativeElement.querySelector<HTMLButtonElement>('c-modal:not([aria-hidden]) c-modal-footer button:first-child').click();
        expect(await switchMapping).toBeFalse();
        expect(router.url).toBe(initialUrl);
        const namespace = harness.routeNativeElement.querySelector<HTMLSelectElement>('#document-mapping-namespace');
        expect(namespace.selectedOptions[0].text).toBe('analytics');
        http.expectNone('/api/getMapping');

        actions[0].click();
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        harness.detectChanges();
        harness.routeNativeElement.querySelector<HTMLButtonElement>('c-modal:not([aria-hidden]) c-modal-footer button:last-child').click();
        await harness.fixture.whenStable();
        expect(router.url).toBe('/views/mappings/source/7?sourceNamespace=files&sourceTable=customers.json');
        http.expectNone('/api/updateDocumentMapping');
    });
});
