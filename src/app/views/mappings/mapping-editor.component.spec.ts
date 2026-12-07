import {NO_ERRORS_SCHEMA, signal} from '@angular/core';
import {ComponentFixture, fakeAsync, TestBed, tick} from '@angular/core/testing';
import {CommonModule} from '@angular/common';
import {FormsModule, ReactiveFormsModule} from '@angular/forms';
import {FormModule, TableModule} from '@coreui/angular';
import {ActivatedRoute, convertToParamMap, Router} from '@angular/router';
import {RouterTestingModule} from '@angular/router/testing';
import {BehaviorSubject, of, Subject, throwError} from 'rxjs';
import {MappingEditorComponent} from './mapping-editor.component';
import {MappingDetail} from './mapping.model';
import {MappingService} from '../../services/mapping.service';
import {CatalogService} from '../../services/catalog.service';
import {ToasterService} from '../../components/toast-exposer/toaster.service';
import {BreadcrumbService} from '../../components/breadcrumb/breadcrumb.service';
import {LeftSidebarService} from '../../components/left-sidebar/left-sidebar.service';
import {DataModel} from '../../models/ui-request.model';
import {TooltipModule} from 'ngx-bootstrap/tooltip';

describe('MappingEditorComponent', () => {
    let sidebar: jasmine.SpyObj<LeftSidebarService>;
    let fixture: ComponentFixture<MappingEditorComponent>;
    let component: MappingEditorComponent;
    let mappings: jasmine.SpyObj<MappingService>;
    let catalog: any;
    let toast: jasmine.SpyObj<ToasterService>;
    let detail: MappingDetail;
    let route: any;

    beforeEach(async () => {
        detail = {
            adapterId: 7, adapterName: 'csv_source', mappingId: 31, mappingName: 'Import', targetEntityId: 50,
            kind: 'PHYSICAL_TO_LOGICAL', sourceModel: DataModel.RELATIONAL, targetModel: DataModel.RELATIONAL,
            availableRules: [{type: 'REL_COPY_COLUMN', label: 'Copy source value'}],
            rules: [{type: 'REL_COPY_COLUMN', targetLogicalColumnId: 101}, {type: 'REL_COPY_COLUMN', targetLogicalColumnId: 102}],
            validation: {
                mappingNameMaxLength: 255, identifierMaxLength: 100, identifierPattern: '[a-zA-Z_][a-zA-Z0-9_]*',
                mappingNameMessage: 'Enter a mapping name of 1–255 characters.', identifierMessage: 'Enter a valid identifier of up to 100 characters.'
            },
            namespaceId: 1, namespaceName: 'public', namespaceCaseSensitive: false, logicalTableName: 'customers',
            revision: 'original', editable: true, removable: false, removesTarget: true,
            physicalSources: [{allocationId: 60, physicalEntityId: 70, namespaceName: 'files', physicalName: 'customers.csv'}], columns: [
                {logicalColumnId: 101, logicalName: 'id', logicalPosition: 1, typeDisplay: 'BIGINT', nullable: false, physicalReferences: [], included: true},
                {logicalColumnId: 102, logicalName: 'name', logicalPosition: 2, typeDisplay: 'VARCHAR', nullable: true, physicalReferences: [], included: true}
            ]
        };
        mappings = jasmine.createSpyObj('MappingService', ['getSummaries', 'getDetail', 'getMapping', 'getSources', 'getDraft', 'getMappings', 'create', 'update', 'validateConversions']);
        mappings.validateConversions.and.returnValue(of({columns: []}));
        mappings.getSummaries.and.returnValue(of({adapters: [{adapterId: 7, adapterName: 'csv_source', mappings: [detail]}]}));
        mappings.getDetail.and.returnValue(of(detail));
        mappings.getMapping.and.callFake(() => mappings.getDetail(7, 31));
        mappings.getMappings.and.returnValue(of({mappings: [detail]}));
        sidebar = jasmine.createSpyObj('LeftSidebarService', ['close', 'open', 'setNodes', 'setTopButtons', 'reset']);
        catalog = {listener: signal(null), entities: signal(new Map()),
            namespaces: signal(new Map([[1, {id: 1, name: 'public', dataModel: DataModel.RELATIONAL, caseSensitive: false}]])),
            getSnapshot: jasmine.createSpy('getSnapshot').and.returnValue(of(null))};
        toast = jasmine.createSpyObj('ToasterService', ['success']);
        route = {
            paramMap: new BehaviorSubject(convertToParamMap({adapterId: '7', mappingId: '31'})),
            queryParamMap: new BehaviorSubject(convertToParamMap({})), snapshot: {data: {}}
        };
        await TestBed.configureTestingModule({
            declarations: [MappingEditorComponent],
            imports: [CommonModule, FormsModule, ReactiveFormsModule, FormModule, TableModule, RouterTestingModule, TooltipModule.forRoot()],
            schemas: [NO_ERRORS_SCHEMA],
            providers: [
                {provide: MappingService, useValue: mappings}, {provide: CatalogService, useValue: catalog},
                {provide: ToasterService, useValue: toast},
                {provide: ActivatedRoute, useValue: route},
                {provide: BreadcrumbService, useValue: {setBreadcrumbs: () => {}, hide: () => {}}},
                {provide: LeftSidebarService, useValue: sidebar}
            ]
        }).compileComponents();
        fixture = TestBed.createComponent(MappingEditorComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    afterEach(() => fixture.destroy());

    function loadConversionField() {
        detail.availableRules = [{type: 'REL_COPY_COLUMN', label: 'Copy'}, {type: 'REL_CONVERT_COLUMN', label: 'Convert'}];
        detail.columns[0] = {...detail.columns[0], type: 'VARCHAR', typeDisplay: 'VARCHAR(40)', precision: 40,
            targetTypeOptions: ['VARCHAR', 'INTEGER', 'DECIMAL'], physicalReferences: [{
                allocationId: 60, physicalEntityId: 70, physicalColumnId: 101, physicalName: 'source_id', physicalPosition: 0,
                type: 'VARCHAR', typeDisplay: 'VARCHAR(40)', precision: 40, nullable: true
            }]};
        detail.typeParameters = {DECIMAL: {minPrecision: 1, maxPrecision: 64, defaultPrecision: 10, maxScale: 64, defaultScale: 0}};
        route.paramMap.next(convertToParamMap({adapterId: '7', mappingId: '31'}));
        fixture.detectChanges();
    }

    function loadTwoConversionFields() {
        detail.columns[1] = {...detail.columns[1], type: 'VARCHAR', typeDisplay: 'VARCHAR(40)', precision: 40,
            targetTypeOptions: ['VARCHAR', 'INTEGER', 'DECIMAL'], physicalReferences: [{
                allocationId: 60, physicalEntityId: 70, physicalColumnId: 102, physicalName: 'source_name', physicalPosition: 1,
                type: 'VARCHAR', typeDisplay: 'VARCHAR(40)', precision: 40, nullable: true
            }]};
        detail.rules.forEach(rule => rule.type = 'REL_CONVERT_COLUMN');
        loadConversionField();
    }

    it('rechecks and shows a spinner only for the changed Convert field', fakeAsync(() => {
        mappings.validateConversions.and.callFake(request => of({columns: request.columns.map(column => ({
            logicalColumnId: column.logicalColumnId, checkedRecords: 10, errors: []
        }))}));
        loadTwoConversionFields();
        tick(300);
        expect(mappings.validateConversions).toHaveBeenCalledTimes(2);
        expect(mappings.validateConversions.calls.allArgs().map(([request]) => request.columns.map(column => column.logicalColumnId))).toEqual([[101], [102]]);
        const secondCheck = component.conversionChecks[102];
        const first = component.columns.at(0);
        first.get('targetType').setValue('INTEGER');
        fixture.detectChanges();
        expect(component.conversionChecks[101].status).toBe('checking');
        expect(component.conversionChecks[102]).toBe(secondCheck);
        expect(fixture.nativeElement.querySelectorAll('.check-column c-spinner').length).toBe(1);
        tick(300);
        expect(mappings.validateConversions).toHaveBeenCalledTimes(3);
        expect(mappings.validateConversions.calls.mostRecent().args[0].columns.map(column => column.logicalColumnId)).toEqual([101]);
        first.get('included').setValue(false);
        tick(300);
        expect(component.conversionChecks[101]).toBeUndefined();
        expect(component.conversionChecks[102]).toBe(secondCheck);
        expect(mappings.validateConversions).toHaveBeenCalledTimes(3);
        first.get('included').setValue(true);
        tick(300);
        expect(mappings.validateConversions).toHaveBeenCalledTimes(4);
        first.get('ruleType').setValue('REL_COPY_COLUMN');
        tick(300);
        expect(component.conversionChecks[101]).toBeUndefined();
        expect(component.conversionChecks[102]).toBe(secondCheck);
        expect(mappings.validateConversions).toHaveBeenCalledTimes(4);
    }));

    it('cancels only the changed field request while other checks finish independently', fakeAsync(() => {
        const firstRequest = new Subject<any>();
        const secondRequest = new Subject<any>();
        mappings.validateConversions.and.callFake(request => request.columns[0].logicalColumnId === 101 ? firstRequest : secondRequest);
        loadTwoConversionFields();
        tick(300);
        expect(firstRequest.observers.length).toBe(1);
        expect(secondRequest.observers.length).toBe(1);
        component.columns.at(0).get('targetType').setValue('INTEGER');
        expect(firstRequest.observers.length).toBe(0);
        expect(secondRequest.observers.length).toBe(1);
        secondRequest.next({columns: [{logicalColumnId: 102, checkedRecords: 10, errors: []}]});
        const secondCheck = component.conversionChecks[102];
        expect(secondCheck.status).toBe('passed');
        firstRequest.next({columns: [{logicalColumnId: 101, checkedRecords: 10, errors: []}]});
        expect(component.conversionChecks[101].status).toBe('checking');
        component.columns.at(0).get('included').setValue(false);
        tick(300);
        expect(component.conversionChecks[101]).toBeUndefined();
        expect(component.conversionChecks[102]).toBe(secondCheck);
        expect(mappings.validateConversions).toHaveBeenCalledTimes(2);
    }));

    it('debounces conversion settings and shows only the first mapping error on hover', fakeAsync(() => {
        const errors = [3, 7].map(recordNumber => ({recordNumber,
            error: {code: 'EXECUTION', message: `Mapping 'Import', column 'id': cannot convert value "bad${recordNumber}" to INTEGER.`}}));
        mappings.validateConversions.and.returnValue(of({columns: [{logicalColumnId: 101, checkedRecords: 10, errors}]}));
        loadConversionField();
        const row = component.columns.at(0);
        row.get('ruleType').setValue('REL_CONVERT_COLUMN');
        row.get('targetType').setValue('INTEGER');
        tick(299);
        expect(mappings.validateConversions).not.toHaveBeenCalled();
        expect(component.conversionChecks[101].status).toBe('checking');
        tick(1);
        fixture.detectChanges();
        expect(mappings.validateConversions).toHaveBeenCalledTimes(1);
        expect(mappings.validateConversions.calls.mostRecent().args[0]).toEqual({adapterId: 7, mappingId: 31,
            expectedRevision: 'original', columns: [{logicalColumnId: 101, logicalName: 'id', included: true,
                ruleType: 'REL_CONVERT_COLUMN', targetType: 'INTEGER'}]});
        const headers = Array.from(fixture.nativeElement.querySelectorAll('thead tr:last-child th')).map((header: HTMLElement) => header.textContent.trim());
        expect(headers.slice(-3)).toEqual(['Type', 'Check', 'Nullable']);
        const errorIcon: HTMLButtonElement = fixture.nativeElement.querySelector('.conversion-error');
        errorIcon.dispatchEvent(new Event('mouseenter'));
        tick();
        fixture.detectChanges();
        const messages = document.body.querySelector('.tooltip-inner').textContent;
        expect(messages).toContain('Record 3:');
        expect(messages).toContain('bad3');
        expect(messages).not.toContain('Record 7:');
        expect(messages).not.toContain('bad7');
        expect(component.conversionChecks[101].result.errors.length).toBe(2);
        errorIcon.click();
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('#conversion-errors-title')).toBeNull();
        errorIcon.dispatchEvent(new Event('mouseleave'));
        tick();
        expect(component.dirty).toBeTrue();
        expect(mappings.update).not.toHaveBeenCalled();
    }));

    it('cancels outdated checks, clears excluded fields and rechecks precision and scale', fakeAsync(() => {
        const stale = new Subject<any>();
        mappings.validateConversions.and.returnValue(stale);
        loadConversionField();
        const row = component.columns.at(0);
        row.get('ruleType').setValue('REL_CONVERT_COLUMN');
        tick(300);
        row.get('targetType').setValue('DECIMAL');
        expect(stale.observers.length).toBe(0);
        stale.next({columns: [{logicalColumnId: 101, checkedRecords: 10, errors: []}]});
        expect(component.conversionChecks[101].status).toBe('checking');
        mappings.validateConversions.and.returnValue(of({columns: [{logicalColumnId: 101, checkedRecords: 4, errors: []}]}));
        tick(300);
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.check-column .fa-check')).not.toBeNull();
        for (const [name, value] of [['targetPrecision', 8], ['targetScale', 2]] as const) {
            const previous = mappings.validateConversions.calls.count();
            row.get(name).setValue(value);
            expect(component.conversionChecks[101].status).toBe('checking');
            tick(300);
            expect(mappings.validateConversions.calls.count()).toBe(previous + 1);
            expect(component.conversionChecks[101].status).toBe('passed');
        }
        row.get('included').setValue(false);
        expect(component.conversionChecks[101]).toBeUndefined();
        tick(300);
        row.get('included').setValue(true);
        row.get('targetScale').setValue(9);
        expect(component.conversionChecks[101]).toBeUndefined();
        tick(300);
    }));

    it('distinguishes unavailable and empty checks from successful samples', fakeAsync(() => {
        mappings.validateConversions.and.returnValue(throwError(() => ({status: 0})));
        loadConversionField();
        component.columns.at(0).get('ruleType').setValue('REL_CONVERT_COLUMN');
        tick(300);
        fixture.detectChanges();
        expect(component.conversionChecks[101].status).toBe('unavailable');
        fixture.nativeElement.querySelector('.conversion-error').dispatchEvent(new Event('focusin'));
        tick();
        fixture.detectChanges();
        expect(document.body.querySelector('.tooltip-inner').textContent).toContain('Cannot reach the server');
        mappings.validateConversions.and.returnValue(of({columns: [{logicalColumnId: 101, checkedRecords: 0, errors: []}]}));
        component.columns.at(0).get('targetType').setValue('INTEGER');
        tick(300);
        fixture.detectChanges();
        expect(document.body.querySelector('.tooltip-inner')).toBeNull();
        expect(component.conversionChecks[101].status).toBe('empty');
        expect(fixture.nativeElement.querySelector('.check-column .fa-check')).toBeNull();
    }));

    it('stops checking when the backend returns a malformed validation response', fakeAsync(() => {
        for (const response of [{}, {columns: {}}, {columns: [{logicalColumnId: 101, checkedRecords: 10}]}]) {
            mappings.validateConversions.and.returnValue(of(response as any));
            loadConversionField();
            component.columns.at(0).get('ruleType').setValue('REL_CONVERT_COLUMN');
            tick(300);
            fixture.detectChanges();
            expect(component.conversionChecks[101].status).toBe('unavailable');
            expect(fixture.nativeElement.querySelector('.check-column c-spinner')).toBeNull();
            expect(fixture.nativeElement.querySelector('.conversion-error').getAttribute('aria-label')).toContain('did not return a conversion check');
        }
    }));

    it('does not restart conversion checks when including or excluding a plain Copy field', fakeAsync(() => {
        detail.columns[1] = {...detail.columns[1], included: false, type: 'VARCHAR', typeDisplay: 'VARCHAR(40)', precision: 40,
            targetTypeOptions: ['VARCHAR'], physicalReferences: [{
                allocationId: 60, physicalEntityId: 70, physicalColumnId: 102, physicalName: 'source_name', physicalPosition: 1,
                type: 'VARCHAR', typeDisplay: 'VARCHAR(40)', precision: 40, nullable: false
            }]};
        mappings.validateConversions.and.returnValue(of({columns: [{logicalColumnId: 101, checkedRecords: 10, errors: []}]}));
        loadConversionField();
        component.columns.at(0).get('ruleType').setValue('REL_CONVERT_COLUMN');
        component.columns.at(0).get('targetType').setValue('INTEGER');
        tick(300);
        expect(mappings.validateConversions).toHaveBeenCalledTimes(1);
        const conversionCheck = component.conversionChecks[101];
        const copy = component.columns.at(1);
        copy.get('included').setValue(true);
        expect(component.conversionChecks[102]).toBeUndefined();
        expect(component.conversionChecks[101]).toBe(conversionCheck);
        copy.get('targetNullable').setValue(false);
        tick(300);
        expect(mappings.validateConversions).toHaveBeenCalledTimes(1);
        expect(component.conversionChecks[102]).toBeUndefined();
        copy.get('included').setValue(false);
        tick(300);
        expect(mappings.validateConversions).toHaveBeenCalledTimes(1);
        expect(component.conversionChecks[101]).toBe(conversionCheck);
    }));

    it('ignores Copy, nullability changes and field renames in conversion validation', fakeAsync(() => {
        loadConversionField();
        const row = component.columns.at(0);
        tick(300);
        expect(mappings.validateConversions).not.toHaveBeenCalled();
        expect(component.conversionChecks[101]).toBeUndefined();
        row.get('targetNullable').setValue(true);
        row.get('targetNullable').setValue(false);
        tick(300);
        expect(mappings.validateConversions).not.toHaveBeenCalled();
        const conversionError = {code: 'EXECUTION', message: 'Cannot convert the source value to INTEGER.'};
        mappings.validateConversions.and.returnValue(of({columns: [{logicalColumnId: 101, checkedRecords: 10,
            errors: [{recordNumber: 2, error: conversionError}]}]}));
        row.get('ruleType').setValue('REL_CONVERT_COLUMN');
        row.get('targetType').setValue('INTEGER');
        expect(component.conversionChecks[101].status).toBe('checking');
        tick(300);
        expect(mappings.validateConversions).toHaveBeenCalledTimes(1);
        expect(mappings.validateConversions.calls.mostRecent().args[0].columns[0].ruleType).toBe('REL_CONVERT_COLUMN');
        expect(mappings.validateConversions.calls.mostRecent().args[0].columns[0]).not.toEqual(jasmine.objectContaining({targetNullable: jasmine.anything()}));
        expect(component.conversionChecks[101].status).toBe('failed');
        const previousCheck = component.conversionChecks[101];
        for (const nullable of [true, false]) {
            row.get('targetNullable').setValue(nullable);
            tick(300);
            expect(component.conversionChecks[101]).toBe(previousCheck);
            expect(mappings.validateConversions).toHaveBeenCalledTimes(1);
        }
        row.get('logicalName').setValue('renamed_id');
        tick(300);
        expect(component.conversionChecks[101]).toBe(previousCheck);
        expect(mappings.validateConversions).toHaveBeenCalledTimes(1);
        row.get('ruleType').setValue('REL_COPY_COLUMN');
        tick(300);
        expect(component.conversionChecks[101]).toBeUndefined();
        expect(mappings.validateConversions).toHaveBeenCalledTimes(1);
    }));

    it('opens a global mapping by ID without requiring an adapter route', () => {
        const breadcrumbs = spyOn(TestBed.inject(BreadcrumbService), 'setBreadcrumbs');
        route.paramMap.next(convertToParamMap({mappingId: '31'}));
        fixture.detectChanges();
        expect(mappings.getMapping).toHaveBeenCalledWith(31);
        expect(component.adapterContext).toBeFalse();
        const path = breadcrumbs.calls.mostRecent().args[0];
        expect(path.map(item => item.name)).toEqual(['Mappings', 'Physical to Logical', 'Edit Mapping']);
        expect(path[1].routerLink).toEqual(['/views/mappings/kind', 'PHYSICAL_TO_LOGICAL']);
        expect(fixture.nativeElement.querySelector('.mapping-list')).toBeNull();
        const node = sidebar.setNodes.calls.mostRecent().args[0][0].children[0];
        expect(sidebar.setNodes.calls.mostRecent().args[0][0].name).toBe('Physical to Logical');
        expect(node.name).toBe('Import');
        expect(fixture.nativeElement.querySelector('.mapping-tag')).toBeNull();
        expect(node.cssClass).toBe('node-content-wrapper-active');
        const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
        node.action(null, null, null);
        expect(navigate).toHaveBeenCalledWith(['/views/mappings', 31, 'edit']);
        navigate.calls.reset();
        fixture.nativeElement.querySelector('.editor-actions button[type="button"]').click();
        expect(navigate).toHaveBeenCalledWith(['/views/mappings']);
        component.form.get('mappingName').setValue('Global edit');
        expect(component.canSave).toBeTrue();
    });

    it('links to the target Mappings tab only alongside the shared target notice', () => {
        expect(fixture.nativeElement.textContent).not.toContain('View all sources for this target');
        expect(fixture.nativeElement.querySelector('.shared-target-info')).toBeNull();
        mappings.getDetail.and.returnValue(of({...detail, fixedTargetEntityId: 50, targetColumns: detail.columns}));
        route.paramMap.next(convertToParamMap({adapterId: '7', mappingId: '31'}));
        fixture.detectChanges();
        const notice: HTMLElement = fixture.nativeElement.querySelector('#shared-target-info');
        const link: HTMLAnchorElement = notice.parentElement.querySelector('a');
        expect(link.textContent.trim()).toBe('View all sources for this target');
        expect(link.getAttribute('href')).toBe('/views/schema-editing/public.customers/mappings');
        mappings.getDetail.and.returnValue(of(detail));
        route.paramMap.next(convertToParamMap({adapterId: '7', mappingId: '31'}));
        fixture.detectChanges();
        expect(fixture.nativeElement.textContent).not.toContain('View all sources for this target');
    });

    it('returns to the same physical source target list only on cancel', () => {
        const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
        route.paramMap.next(convertToParamMap({mappingId: '31'}));
        route.queryParamMap.next(convertToParamMap({returnSourceAdapterId: '7', returnSourceNamespace: 'files', returnSourceTable: 'customers.csv'}));
        fixture.detectChanges();
        fixture.nativeElement.querySelector('.editor-actions button[type="button"]').click();
        const destination = {queryParams: {sourceNamespace: 'files', sourceTable: 'customers.csv'}};
        expect(navigate).toHaveBeenCalledWith(['/views/mappings/source', 7], destination);
        navigate.calls.reset();
        component.form.get('mappingName').setValue('Renamed');
        mappings.update.and.returnValue(of({...detail, mappingName: 'Renamed'}));
        component.save();
        expect(navigate).not.toHaveBeenCalled();
        expect(component.dirty).toBeFalse();
        component.cancel();
        expect(navigate).toHaveBeenCalledWith(['/views/mappings/source', 7], destination);
    });

    it('creates another target and opens its editor with the physical source return context', () => {
        const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
        route.snapshot.data = {create: true};
        mappings.getDraft.and.returnValue(of({...detail, mappingId: -1, mappingName: 'Another import', logicalTableName: 'customers_archive'}));
        route.paramMap.next(convertToParamMap({}));
        route.queryParamMap.next(convertToParamMap({adapterId: '7', targetEntityId: '50', sourceAllocationId: '60',
            returnSourceAdapterId: '7', returnSourceNamespace: 'files', returnSourceTable: 'customers.csv'}));
        fixture.detectChanges();
        expect(component.canSave).toBeTrue();
        expect(fixture.nativeElement.textContent).not.toContain('View all sources for this target');
        mappings.create.and.returnValue(of({...detail, mappingId: 33, targetEntityId: 55, logicalTableName: 'customers_archive'}));
        component.save();
        expect(mappings.create.calls.mostRecent().args[0].sourceAllocationId).toBe(60);
        expect(mappings.create.calls.mostRecent().args[0].targetEntityId).toBe(50);
        expect(navigate).toHaveBeenCalledOnceWith(['/views/mappings', 33, 'edit'], {replaceUrl: true,
            queryParams: {returnSourceAdapterId: 7, returnSourceNamespace: 'files', returnSourceTable: 'customers.csv'}});
        expect(component.isCreate).toBeFalse();
        navigate.calls.reset();
        component.form.get('mappingName').setValue('Another edit');
        mappings.update.and.returnValue(of({...component.detail, mappingName: 'Another edit', revision: 'updated'}));
        component.save();
        expect(mappings.create).toHaveBeenCalledTimes(1);
        expect(mappings.update.calls.mostRecent().args[0].mappingId).toBe(33);
        expect(navigate).not.toHaveBeenCalled();
    });

    it('preserves the kind list through creation, subsequent saves and Cancel', () => {
        const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
        route.snapshot.data = {create: true};
        mappings.getDraft.and.returnValue(of({...detail, mappingId: -1, mappingName: 'New mapping'}));
        route.paramMap.next(convertToParamMap({}));
        route.queryParamMap.next(convertToParamMap({adapterId: '7', targetEntityId: '50', returnKind: 'PHYSICAL_TO_LOGICAL'}));
        fixture.detectChanges();
        const list = ['/views/mappings/kind', 'PHYSICAL_TO_LOGICAL'];
        expect(component.backLink).toEqual(list);
        mappings.create.and.returnValue(of({...detail, mappingId: 33, mappingName: 'Created', revision: 'created'}));
        component.save();
        expect(navigate).toHaveBeenCalledOnceWith(['/views/mappings', 33, 'edit'], {queryParams: {returnKind: 'PHYSICAL_TO_LOGICAL'}, replaceUrl: true});
        navigate.calls.reset();
        component.form.get('mappingName').setValue('Edited');
        mappings.update.and.returnValue(of({...detail, mappingId: 33, mappingName: 'Edited', revision: 'edited'}));
        component.save();
        expect(navigate).not.toHaveBeenCalled();
        component.cancel();
        expect(navigate).toHaveBeenCalledOnceWith(list);
    });

    it('keeps the adapter sidebar and breadcrumbs when creating and returns to its list on cancel', () => {
        const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
        const breadcrumbs = spyOn(TestBed.inject(BreadcrumbService), 'setBreadcrumbs');
        const other = {...detail, adapterId: 8, adapterName: 'other_source', mappingId: 32, mappingName: 'Other import'};
        mappings.getMappings.and.returnValue(of({mappings: [detail, other]}));
        route.snapshot.data = {create: true};
        mappings.getDraft.and.returnValue(of({...detail, mappingId: -1, mappingName: 'New mapping', logicalTableName: 'customers_archive'}));
        route.paramMap.next(convertToParamMap({adapterId: '7'}));
        route.queryParamMap.next(convertToParamMap({targetEntityId: '50'}));
        fixture.detectChanges();

        expect(mappings.getDraft).toHaveBeenCalledWith(7, 50);
        const path = breadcrumbs.calls.mostRecent().args[0];
        expect(path.map(item => item.name)).toEqual(['Adapters', 'csv_source Mappings', 'Create Mapping']);
        expect(path[1].routerLink).toEqual(['/views/adapters', 7, 'mappings', 'list']);
        const groups = sidebar.setNodes.calls.mostRecent().args[0];
        expect(groups.map(group => group.name)).toEqual(['csv_source']);
        expect(groups[0].children.map(node => node.name)).toEqual([detail.mappingName]);
        const name = component.form.get('mappingName');
        name.setValue(other.mappingName);
        expect(name.hasError('duplicateMappingName')).toBeTrue();
        name.setValue('New mapping');

        fixture.nativeElement.querySelector('.editor-actions button').click();

        expect(navigate).toHaveBeenCalledOnceWith(['/views/adapters', 7, 'mappings', 'list']);
        expect(mappings.create).not.toHaveBeenCalled();
    });

    it('opens a mapping created from an adapter in that adapter editor', () => {
        const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
        route.snapshot.data = {create: true};
        mappings.getDraft.and.returnValue(of({...detail, mappingId: -1, mappingName: 'New mapping'}));
        route.paramMap.next(convertToParamMap({adapterId: '7'}));
        route.queryParamMap.next(convertToParamMap({targetEntityId: '50'}));
        fixture.detectChanges();

        mappings.create.and.returnValue(of({...detail, mappingId: 32, mappingName: 'New mapping'}));
        component.save();

        expect(navigate).toHaveBeenCalledOnceWith(['/views/adapters', 7, 'mappings', 32], {queryParams: null, replaceUrl: true});
    });

    it('rejects an incomplete source return destination', () => {
        mappings.getDetail.calls.reset();
        route.queryParamMap.next(convertToParamMap({returnSourceAdapterId: '7'}));
        fixture.detectChanges();
        expect(component.loadError).toBe('The physical source is invalid.');
        expect(mappings.getDetail).not.toHaveBeenCalled();
        expect(fixture.nativeElement.querySelector('form')).toBeNull();
    });

    it('locks the existing target and validates source compatibility before saving', () => {
        const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
        route.snapshot.data = {create: true};
        mappings.getDraft.and.returnValue(of({...detail, mappingId: -1, mappingName: 'New incoming mapping', fixedTargetEntityId: 50, targetColumns: detail.columns}));
        route.paramMap.next(convertToParamMap({}));
        route.queryParamMap.next(convertToParamMap({adapterId: '7', targetEntityId: '51', existingTargetEntityId: '50', returnTargetEntityId: '50'}));
        fixture.detectChanges();
        expect(mappings.getDraft).toHaveBeenCalledWith(7, 51, 50, undefined);
        const notice: HTMLElement = fixture.nativeElement.querySelector('#existing-target-info');
        expect(notice.textContent.trim()).toBe('This mapping uses an existing target table. Its namespace, name, and mapping rules are fixed.');
        expect(notice.previousElementSibling).toBe(fixture.nativeElement.querySelector('[aria-label="Target"]'));
        expect(fixture.nativeElement.querySelector('#shared-target-info')).toBeNull();
        expect(component.form.get('targetNamespaceId').disabled).toBeTrue();
        expect(component.form.get('logicalTableName').disabled).toBeTrue();
        expect(component.canSave).toBeTrue();
        component.columns.at(0).get('included').setValue(false);
        fixture.detectChanges();
        expect(component.canSave).toBeFalse();
        expect(fixture.nativeElement.textContent).toContain('The included source fields must match all existing target columns');
        component.columns.at(0).get('included').setValue(true);
        expect(component.canSave).toBeTrue();
        mappings.create.and.returnValue(of({...detail, mappingId: 32}));
        component.save();
        expect(mappings.create.calls.mostRecent().args[0].existingTargetEntityId).toBe(50);
        expect(mappings.create.calls.mostRecent().args[0].targetEntityId).toBe(51);
        expect(navigate).toHaveBeenCalledOnceWith(['/views/mappings', 32, 'edit'], {queryParams: {returnTargetEntityId: 50}, replaceUrl: true});
    });

    it('shows Cancel and Save and returns to the adapter mapping list on cancel', () => {
        const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
        const buttons: HTMLButtonElement[] = Array.from(fixture.nativeElement.querySelectorAll('.editor-actions button'));
        expect(buttons.map(button => button.textContent.trim())).toEqual(['Cancel', 'Save']);
        expect(buttons[0].disabled).toBeFalse();
        buttons[0].click();
        expect(navigate).toHaveBeenCalledOnceWith(['/views/adapters', 7, 'mappings', 'list']);
        expect(mappings.update).not.toHaveBeenCalled();
        component.saving = true;
        fixture.detectChanges();
        expect(buttons[0].disabled).toBeTrue();
    });

    it('returns to the table Mappings tab only on cancel', () => {
        catalog.entities.set(new Map([[50, {id: 50, namespaceId: 1, name: 'customers'}]]));
        const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
        route.queryParamMap.next(convertToParamMap({returnTargetEntityId: '50'}));
        fixture.detectChanges();
        fixture.nativeElement.querySelector('.editor-actions button').click();
        expect(navigate).toHaveBeenCalledWith(['/views/schema-editing', 'public.customers', 'mappings']);
        navigate.calls.reset();
        component.form.get('mappingName').setValue('Renamed');
        mappings.update.and.returnValue(of({...detail, mappingName: 'Renamed'}));
        component.save();
        expect(navigate).not.toHaveBeenCalled();
        expect(component.dirty).toBeFalse();
        component.cancel();
        expect(navigate).toHaveBeenCalledWith(['/views/schema-editing', 'public.customers', 'mappings']);
    });

    for (const context of [
        {name: 'adapter', params: {adapterId: '7', mappingId: '31'}, query: {}},
        {name: 'global', params: {mappingId: '31'}, query: {}},
        {name: 'kind list', params: {mappingId: '31'}, query: {returnKind: 'PHYSICAL_TO_LOGICAL'}},
        {name: 'source', params: {mappingId: '31'}, query: {returnSourceAdapterId: '7', returnSourceNamespace: 'files', returnSourceTable: 'customers.csv'}},
        {name: 'target', params: {mappingId: '31'}, query: {returnTargetEntityId: '50'}}
    ]) {
        it('keeps the ' + context.name + ' editor open for consecutive saves using the latest revision', () => {
            const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
            route.paramMap.next(convertToParamMap(context.params));
            route.queryParamMap.next(convertToParamMap(context.query));
            fixture.detectChanges();
            for (const [index, revision] of ['first', 'second'].entries()) {
                component.form.get('mappingName').setValue('Renamed ' + revision);
                expect(component.canSave).toBeTrue();
                mappings.update.and.returnValue(of({...detail, mappingName: 'Renamed ' + revision, revision}));
                component.save();
                expect(mappings.update.calls.mostRecent().args[0].expectedRevision).toBe(index === 0 ? 'original' : 'first');
                expect(component.detail.revision).toBe(revision);
                expect(component.dirty).toBeFalse();
                expect(component.canDeactivate()).toBeTrue();
                expect(component.canSave).toBeFalse();
                expect(navigate).not.toHaveBeenCalled();
            }
            expect(catalog.getSnapshot).toHaveBeenCalledTimes(2);
            if (context.name === 'kind list') {
                expect(component.backLink).toEqual(['/views/mappings/kind', 'PHYSICAL_TO_LOGICAL']);
                component.cancel();
                expect(navigate).toHaveBeenCalledOnceWith(component.backLink);
            }
        });
    }

    it('keeps a shared target schema fixed while allowing the mapping to be renamed', () => {
        mappings.getDetail.and.returnValue(of({...detail, fixedTargetEntityId: 50, targetColumns: detail.columns}));
        route.paramMap.next(convertToParamMap({adapterId: '7', mappingId: '31'}));
        fixture.detectChanges();
        const notice: HTMLElement = fixture.nativeElement.querySelector('#shared-target-info');
        expect(notice.textContent.trim()).toBe('This mapping uses a target table shared by multiple sources. The target information and mapping rules are fixed.');
        expect(notice.parentElement.parentElement).toBe(fixture.nativeElement.querySelector('.source-target-grid'));
        expect(notice.parentElement.previousElementSibling).toBe(fixture.nativeElement.querySelector('[aria-label="Target"]'));
        expect(fixture.nativeElement.querySelector('fieldset').getAttribute('aria-describedby')).toBe('shared-target-info');
        expect(fixture.nativeElement.querySelector('#existing-target-info')).toBeNull();
        expect(fixture.nativeElement.querySelector('[aria-label="Rename mapping"]')).not.toBeNull();
        expect(component.columns.disabled).toBeTrue();
        expect(component.form.get('logicalTableName').disabled).toBeTrue();
        component.form.get('mappingName').setValue('Renamed');
        expect(component.canSave).toBeTrue();
    });

    it('opens details without editable controls or save actions', () => {
        const breadcrumbs = spyOn(TestBed.inject(BreadcrumbService), 'setBreadcrumbs');
        route.snapshot.data = {readOnly: true};
        route.paramMap.next(convertToParamMap({mappingId: '31'}));
        fixture.detectChanges();
        expect(component.form.disabled).toBeTrue();
        expect(breadcrumbs.calls.mostRecent().args[0].map(item => item.name)).toEqual(['Mappings', 'Physical to Logical', 'Mapping Details']);
        expect(component.canSave).toBeFalse();
        expect(fixture.nativeElement.querySelector('button[type="submit"]')).toBeNull();
        expect(fixture.nativeElement.querySelector('[aria-label="Include all fields"]').disabled).toBeTrue();
    });

    it('creates from a source draft and opens the saved mapping without sending a provisional mapping ID', () => {
        const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
        route.snapshot.data = {create: true};
        mappings.getDraft.and.returnValue(of({...detail, mappingId: -1, mappingName: 'New mapping', revision: 'draft'}));
        route.paramMap.next(convertToParamMap({}));
        route.queryParamMap.next(convertToParamMap({adapterId: '7', targetEntityId: '50'}));
        fixture.detectChanges();
        expect(component.canSave).toBeTrue();
        expect(mappings.getDraft).toHaveBeenCalledWith(7, 50);
        expect(mappings.getSources).not.toHaveBeenCalled();
        expect(fixture.nativeElement.querySelector('#mapping-source')).toBeNull();
        expect(fixture.nativeElement.querySelector('#source-table-0').textContent).toContain('customers.csv');
        component.form.get('mappingName').setValue('Created');
        mappings.create.and.returnValue(of({...detail, mappingName: 'Created', mappingId: 32}));
        component.save();
        const request = mappings.create.calls.mostRecent().args[0];
        expect(request.targetEntityId).toBe(50);
        expect(request.expectedRevision).toBe('draft');
        expect('mappingId' in request).toBeFalse();
        expect(mappings.update).not.toHaveBeenCalled();
        expect(navigate).toHaveBeenCalledWith(['/views/mappings', 32, 'edit'], {queryParams: null, replaceUrl: true});
    });

    it('sorts sidebar mappings by name and preserves the explicitly selected mapping', () => {
        const first = {...detail, mappingName: 'csv2_customers_mapping', logicalTableName: 'customers_target_1'};
        const second = {...detail, mappingId: 32, mappingName: 'csv2_customers_mapping_1', logicalTableName: 'customers_target'};
        mappings.getSummaries.and.returnValue(of({adapters: [{adapterId: 7, adapterName: 'csv_source', mappings: [second, first]}]}));
        mappings.getMappings.and.returnValue(of({mappings: [second, first]}));
        mappings.getDetail.and.callFake((adapterId, mappingId) => of(mappingId === first.mappingId ? first : second));
        const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
        route.paramMap.next(convertToParamMap({adapterId: '7', mappingId: String(first.mappingId)}));
        fixture.detectChanges();
        expect(sidebar.setNodes.calls.mostRecent().args[0][0].children.map(node => node.name)).toEqual([first.mappingName, second.mappingName]);
        expect(navigate).not.toHaveBeenCalled();
        route.paramMap.next(convertToParamMap({adapterId: '7', mappingId: String(first.mappingId)}));
        fixture.detectChanges();
        expect(component.detail.mappingId).toBe(first.mappingId);
        expect(sidebar.setNodes.calls.mostRecent().args[0][0].children[0].cssClass).toBe('node-content-wrapper-active');
        route.paramMap.next(convertToParamMap({adapterId: '7', mappingId: String(second.mappingId)}));
        fixture.detectChanges();
        expect(component.detail.mappingId).toBe(second.mappingId);
        expect(sidebar.setNodes.calls.mostRecent().args[0][0].children[1].cssClass).toBe('node-content-wrapper-active');
        expect(navigate).not.toHaveBeenCalled();
    });

    it('requires an explicit mapping ID instead of opening the first adapter mapping', () => {
        const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
        mappings.getDetail.calls.reset();
        route.paramMap.next(convertToParamMap({adapterId: '7'}));
        fixture.detectChanges();
        expect(component.loadError).toBe('Choose a mapping from the mapping list.');
        expect(mappings.getDetail).not.toHaveBeenCalled();
        expect(navigate).not.toHaveBeenCalled();
    });

    it('loads the saved definition and compares values rather than form touch state', () => {
        expect(mappings.getDetail).toHaveBeenCalledWith(7, 31);
        const group = sidebar.setNodes.calls.mostRecent().args[0][0];
        expect(group.name).toBe('csv_source');
        expect(group.cssClass).toBe('');
        expect(group.isAutoExpand()).toBeFalse();
        const node = group.children[0];
        const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
        group.action(null, null, null);
        expect(navigate).toHaveBeenCalledWith(['/views/adapters', 7, 'mappings', 'list']);
        navigate.calls.reset();
        node.action(null, null, null);
        expect(navigate).toHaveBeenCalledWith(['/views/adapters', 7, 'mappings', 31]);
        expect(fixture.nativeElement.querySelector('.mapping-list')).toBeNull();
        expect(component.dirty).toBeFalse();
        component.form.get('mappingName').setValue('Changed');
        expect(component.canSave).toBeTrue();
        component.form.get('mappingName').setValue('Import');
        expect(component.dirty).toBeFalse();
    });

    it('redirects a document response from a generic mapping URL before creating a column form', () => {
        const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
        mappings.getMapping.and.returnValue(of({
            ...detail, targetModel: DataModel.DOCUMENT, logicalCollectionName: 'customers', sourceAllocationId: 60,
            rules: [{type: 'DOCUMENT_COPY_ENTIRE'}]
        }));
        route.paramMap.next(convertToParamMap({mappingId: '31'}));

        expect(navigate).toHaveBeenCalledOnceWith(['/views/mappings', 'document', 31], {queryParams: null, replaceUrl: true});
        expect(component.form).toBeNull();
    });

    it('renders data models without repeating the mapping kind in the editor header', async () => {
        detail.kind = 'LOGICAL_TO_LOGICAL';
        detail.sourceModel = DataModel.DOCUMENT;
        detail.targetModel = DataModel.GRAPH;
        catalog.namespaces.set(new Map([[1, {id: 1, name: 'public', dataModel: DataModel.GRAPH, caseSensitive: false}]]));
        await component.reloadSaved();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        const root: HTMLElement = fixture.nativeElement;
        expect(root.querySelector('#mapping-relationship')).toBeNull();
        expect(root.querySelector('c-card-header').textContent).not.toContain('Logical to Logical');
        expect(root.querySelector('#source-model').textContent).toContain('Data model: Document');
        expect(root.querySelector('#source-model').tagName).toBe('P');
        expect(root.querySelector('#target-model').textContent).toContain('Data model: Graph');
        expect(root.querySelector('#target-model').tagName).toBe('P');
        expect(sidebar.setNodes.calls.mostRecent().args[0][0].children[0].name).toBe('Import');
    });

    it('uses explicit inclusion flags and saved rule identities for rule labels', async () => {
        detail.rules = [{type: 'TRANSFORM', targetLogicalColumnId: 102}];
        detail.columns = detail.columns.map((column, index) => ({...column, included: index === 1}));
        detail.editable = false;
        await component.reloadSaved();
        fixture.detectChanges();
        const rows = fixture.nativeElement.querySelectorAll('.rules-table tbody tr');
        expect(rows[0].querySelector('input[type="checkbox"]').checked).toBeFalse();
        expect(rows[0].querySelector('.rule-label').textContent).toBe('Copy source value');
        expect(rows[1].querySelector('input[type="checkbox"]').checked).toBeTrue();
        expect(rows[1].querySelector('.rule-label').textContent).toBe('Unsupported rule (TRANSFORM)');
    });

    it('renders physical source metadata, collection types and separate nullable checkboxes', () => {
        detail.physicalSources = [{allocationId: 60, physicalEntityId: 70, namespaceName: 'files', physicalName: 'customers.csv'}];
        detail.columns[0].typeDisplay = 'INTEGER ARRAY(8,2)';
        detail.columns[0].physicalReferences = [{allocationId: 60, physicalEntityId: 70, physicalColumnId: 101,
            physicalName: 'source_scores', physicalPosition: 4, typeDisplay: 'SMALLINT ARRAY(8,2) NOT NULL', nullable: false}];
        fixture.detectChanges();
        const root: HTMLElement = fixture.nativeElement;
        expect(root.querySelector('#source-namespace-0').textContent).toContain('files');
        expect(root.querySelector('#source-table-0').textContent).toContain('customers.csv');
        const source = root.querySelector('.rules-table tbody');
        expect(source.querySelector('.source-name').textContent).toContain('source_scores');
        expect(source.querySelector('.source-position')).toBeNull();
        expect(source.querySelector('.source-cell.type-cell').textContent.trim()).toBe('SMALLINT ARRAY(8,2)');
        expect(source.querySelector<HTMLInputElement>('.source-cell input').checked).toBeFalse();
        expect(source.querySelector<HTMLInputElement>('.source-cell input').disabled).toBeTrue();
        expect(source.querySelector('.target-type').textContent).toContain('INTEGER ARRAY(8,2)');
        expect(source.querySelector<HTMLInputElement>('[aria-label="Nullable id"]').checked).toBeFalse();
    });

    it('uses backend validation limits, pattern and guidance, preserving existing imported identifiers', async () => {
        detail.validation = {
            mappingNameMaxLength: 8, identifierMaxLength: 6, identifierPattern: '[a-z][a-z0-9-]*',
            mappingNameMessage: 'Server name guidance', identifierMessage: 'Server identifier guidance'
        };
        await component.reloadSaved();
        expect(component.form.get('logicalTableName').valid).toBeTrue();
        component.form.get('mappingName').setValue(' 12345678 ');
        expect(component.form.get('mappingName').valid).toBeTrue();
        component.form.get('mappingName').setValue('123456789');
        expect(component.canSave).toBeFalse();
        component.form.get('logicalTableName').setValue('a-b');
        expect(component.form.get('logicalTableName').valid).toBeTrue();
        component.form.get('logicalTableName').setValue('a_b');
        expect(component.form.get('logicalTableName').invalid).toBeTrue();
        component.columns.at(0).get('logicalName').setValue('abcdefg');
        expect(component.columns.at(0).invalid).toBeTrue();
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('#mapping-name-error').textContent).toContain('Server name guidance');
        expect(fixture.nativeElement.querySelector('#table-name-error').textContent).toContain('Server identifier guidance');
        expect(fixture.nativeElement.querySelector('#column-error-101').textContent).toContain('Server identifier guidance');
    });

    it('rejects duplicate column names using namespace case rules', () => {
        component.columns.at(1).get('logicalName').setValue('ID');
        expect(component.columns.at(1).get('logicalName').hasError('duplicateColumnName')).toBeTrue();
        expect(component.canSave).toBeFalse();
    });

    for (const create of [false, true]) {
        it(`validates target entity names while typing during ${create ? 'creation' : 'editing'}`, () => {
            if (create) {
                route.snapshot.data = {create: true};
                mappings.getDraft.and.returnValue(of({...detail, mappingId: -1, mappingName: 'New mapping', logicalTableName: 'customers_mapped', revision: 'draft'}));
                route.paramMap.next(convertToParamMap({}));
                route.queryParamMap.next(convertToParamMap({adapterId: '7', targetEntityId: '50'}));
            }
            catalog.entities.set(new Map([
                [50, {id: 50, name: 'customers', namespaceId: 1}],
                [51, {id: 51, name: 'orders', namespaceId: 1}],
                [52, {id: 52, name: 'other_namespace', namespaceId: 2}]
            ]));
            fixture.detectChanges();
            const input: HTMLInputElement = fixture.nativeElement.querySelector('#table-name');
            input.value = ' ORDERS ';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();
            const feedback: HTMLElement = fixture.nativeElement.querySelector('#table-name-error');
            expect(feedback.tagName).toBe('C-FORM-FEEDBACK');
            expect(feedback.textContent).toContain('An entity with this name already exists in the namespace.');
            expect(getComputedStyle(feedback).display).not.toBe('none');
            expect(input.classList).toContain('is-invalid');
            expect(component.canSave).toBeFalse();
            expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
            input.value = 'customers';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();
            expect(component.form.get('logicalTableName').hasError('duplicateEntityName')).toBe(create);
            input.value = 'other_namespace';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();
            expect(fixture.nativeElement.querySelector('#table-name-error')).toBeNull();
            expect(component.canSave).toBeTrue();
        });
    }

    it('uses namespace case rules and revalidates target names when the catalog changes', async () => {
        detail.namespaceCaseSensitive = true;
        catalog.namespaces.set(new Map([[1, {id: 1, name: 'public', dataModel: DataModel.RELATIONAL, caseSensitive: true}]]));
        await component.reloadSaved();
        catalog.entities.set(new Map([[51, {id: 51, name: 'Orders', namespaceId: 1}]]));
        component.form.get('logicalTableName').setValue('orders');
        expect(component.form.get('logicalTableName').valid).toBeTrue();
        catalog.entities.set(new Map([[51, {id: 51, name: 'orders', namespaceId: 1}]]));
        catalog.listener.set({});
        fixture.detectChanges();
        expect(component.form.get('logicalTableName').hasError('duplicateEntityName')).toBeTrue();
    });

    it('shows and clears table and column validation errors inline without a status alert', () => {
        component.form.get('logicalTableName').setValue('draft_table');
        mappings.update.and.returnValue(throwError(() => ({status: 400, error: {code: 'VALIDATION', message: 'Correct fields',
            fieldErrors: {logicalTableName: 'An entity with this name already exists in the namespace.', 'columns.101': 'Server column feedback'}}})));
        component.save();
        fixture.detectChanges();
        expect(component.canSave).toBeFalse();
        expect(fixture.nativeElement.querySelector('#column-error-101').tagName).toBe('C-FORM-FEEDBACK');
        expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
        component.form.get('logicalTableName').setValue('corrected_table');
        expect(component.saveError.fieldErrors.logicalTableName).toBeUndefined();
        component.columns.at(0).get('logicalName').setValue('corrected_id');
        fixture.detectChanges();
        expect(component.saveError).toBeNull();
        expect(component.canSave).toBeTrue();
        component.columns.at(0).get('logicalName').setValue('NAME');
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('#column-error-101').textContent).toContain('Logical column names must be unique.');
        component.columns.at(0).get('logicalName').setValue('corrected_id');
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('#column-error-101')).toBeNull();
        expect(component.columns.at(1).get('logicalName').valid).toBeTrue();
    });

    it('renames from the title without saving or losing pending target edits', async () => {
        const root: HTMLElement = fixture.nativeElement;
        expect(root.querySelector('.mapping-title').textContent.trim()).toBe('Import');
        expect(root.querySelector('form #mapping-name')).toBeNull();
        expect(root.querySelector('form #mapping-relationship')).toBeNull();
        component.form.get('logicalTableName').setValue('draft_table');
        component.columns.at(0).get('logicalName').setValue('draft_id');
        root.querySelector<HTMLButtonElement>('[aria-label="Rename mapping"]').click();
        fixture.detectChanges();
        await fixture.whenStable();
        const input = root.querySelector<HTMLInputElement>('#mapping-name');
        expect(input.placeholder).toBe('Import');
        expect(input.parentElement.querySelectorAll('button').length).toBe(1);
        expect(input.parentElement.querySelector('button').textContent).toBe('rename');
        expect(parseFloat(getComputedStyle(input.parentElement).maxWidth)).toBeGreaterThanOrEqual(600);
        input.value = 'Renamed mapping';
        input.dispatchEvent(new Event('input'));
        const renameButton = input.parentElement.querySelector<HTMLButtonElement>('button');
        renameButton.focus();
        fixture.detectChanges();
        expect(component.nameEditing).toBeTrue();
        renameButton.click();
        fixture.detectChanges();
        expect(mappings.update).not.toHaveBeenCalled();
        expect(component.form.get('logicalTableName').value).toBe('draft_table');
        expect(component.columns.at(0).get('logicalName').value).toBe('draft_id');
        expect(component.detail.revision).toBe('original');
        expect(component.detail.mappingName).toBe('Import');
        expect(component.dirty).toBeTrue();
        expect(root.querySelector('.mapping-title').textContent).toBe('Renamed mapping');
        expect(root.querySelector('#mapping-name')).toBeNull();
        expect(toast.success).not.toHaveBeenCalled();
        mappings.update.and.returnValue(of({...detail, mappingName: 'Renamed mapping', logicalTableName: 'draft_table',
            columns: detail.columns.map((column, i) => ({...column, logicalName: i === 0 ? 'draft_id' : column.logicalName})), revision: 'saved'}));
        root.querySelector<HTMLButtonElement>('button[type="submit"]').click();
        const request = mappings.update.calls.mostRecent().args[0];
        expect(request.mappingName).toBe('Renamed mapping');
        expect(request.logicalTableName).toBe('draft_table');
        expect(request.columns[0].logicalName).toBe('draft_id');
        expect(component.dirty).toBeFalse();
        expect(toast.success).toHaveBeenCalledWith('Mapping saved.');
    });

    it('keeps valid draft names on focus loss or outside click without saving or discarding target edits', async () => {
        const root: HTMLElement = fixture.nativeElement;
        component.form.get('logicalTableName').setValue('draft_table');
        component.columns.at(0).get('logicalName').setValue('draft_id');
        root.querySelector<HTMLButtonElement>('[aria-label="Rename mapping"]').click();
        fixture.detectChanges();
        await fixture.whenStable();
        const input = root.querySelector<HTMLInputElement>('#mapping-name');
        input.value = 'Unconfirmed name';
        input.dispatchEvent(new Event('input'));
        root.querySelector<HTMLInputElement>('#table-name').focus();
        fixture.detectChanges();
        expect(root.querySelector('.mapping-name-input')).toBeNull();
        expect(root.querySelector('.mapping-title').textContent).toBe('Unconfirmed name');
        expect(component.form.get('logicalTableName').value).toBe('draft_table');
        expect(component.columns.at(0).get('logicalName').value).toBe('draft_id');
        expect(component.dirty).toBeTrue();
        root.querySelector<HTMLButtonElement>('[aria-label="Rename mapping"]').click();
        fixture.detectChanges();
        await fixture.whenStable();
        component.form.get('mappingName').setValue('Another unconfirmed name');
        root.querySelector<HTMLElement>('h1').click();
        fixture.detectChanges();
        expect(root.querySelector('.mapping-name-input')).toBeNull();
        expect(root.querySelector('.mapping-title').textContent).toBe('Another unconfirmed name');
        expect(component.detail.mappingName).toBe('Import');
        expect(mappings.update).not.toHaveBeenCalled();
    });

    it('lets a new mapping change its draft title and cancel another rename without creating it', () => {
        route.snapshot.data = {create: true};
        mappings.getDraft.and.returnValue(of({...detail, mappingId: -1, mappingName: 'Suggested name', revision: 'draft'}));
        route.paramMap.next(convertToParamMap({}));
        route.queryParamMap.next(convertToParamMap({adapterId: '7', targetEntityId: '50'}));
        component.startRename();
        component.form.get('mappingName').setValue('My mapping');
        component.renameMapping();
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.mapping-title').textContent).toBe('My mapping');
        expect(mappings.create).not.toHaveBeenCalled();
        expect(mappings.update).not.toHaveBeenCalled();
        component.startRename();
        component.form.get('mappingName').setValue('Cancelled');
        component.cancelRename();
        expect(component.form.get('mappingName').value).toBe('My mapping');
    });

    it('restores the last valid draft name when an invalid rename loses focus or Escape is pressed', async () => {
        const root: HTMLElement = fixture.nativeElement;
        component.startRename();
        component.form.get('mappingName').setValue('Valid draft');
        component.renameMapping();
        for (const cancel of ['blur', 'escape']) {
            component.startRename();
            fixture.detectChanges();
            await fixture.whenStable();
            const input = root.querySelector<HTMLInputElement>('#mapping-name');
            input.value = cancel === 'blur' ? ' ' : 'Cancelled draft';
            input.dispatchEvent(new Event('input'));
            if (cancel === 'blur') {
                root.querySelector<HTMLInputElement>('#table-name').focus();
            } else {
                input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}));
            }
            fixture.detectChanges();
            expect(root.querySelector('.mapping-title').textContent).toBe('Valid draft');
            expect(root.querySelector('#mapping-name')).toBeNull();
        }
        expect(mappings.update).not.toHaveBeenCalled();
    });

    it('lays out vertical source and target information beside each other above the rules', () => {
        const root: HTMLElement = fixture.nativeElement;
        root.style.width = '1200px';
        const source: HTMLElement = root.querySelector('section[aria-label="Source"]');
        const target: HTMLElement = root.querySelector('section[aria-label="Target"]');
        expect(source.querySelectorAll('input, select, button').length).toBe(0);
        expect(root.querySelector('#source-adapter')).toBeNull();
        expect(source.textContent).toContain('Namespace: files');
        expect(source.textContent).toContain('Data model: Relational');
        expect(source.textContent).toContain('Table name: customers.csv');
        expect(root.querySelector('#mapping-source-heading').textContent).toBe('Source Information');
        expect(root.querySelector('#mapping-target-heading').textContent).toBe('Target Information');
        expect(Math.abs(target.getBoundingClientRect().top - source.getBoundingClientRect().top)).toBeLessThan(1);
        expect(target.getBoundingClientRect().left).toBeGreaterThan(source.getBoundingClientRect().right);
        expect(target.getBoundingClientRect().right).toBeLessThan(root.getBoundingClientRect().right);
        expect(getComputedStyle(source).borderTopWidth).toBe('0px');
        expect(getComputedStyle(target).borderTopWidth).toBe('0px');
        expect(target.querySelectorAll('input').length).toBe(1);
        expect(target.querySelectorAll('select').length).toBe(1);
        expect(target.querySelector<HTMLSelectElement>('#target-namespace').disabled).toBeFalse();
        expect(target.querySelector<HTMLInputElement>('#table-name').readOnly).toBeFalse();
        const rules: HTMLElement = root.querySelector('.rules-section');
        expect(rules.getBoundingClientRect().top).toBeGreaterThanOrEqual(target.getBoundingClientRect().bottom);
        const sourceFields = Array.from(source.querySelectorAll<HTMLElement>('.metadata-grid > *'));
        const fields = Array.from(target.querySelectorAll<HTMLElement>('.metadata-grid > *'));
        expect(fields.length).toBe(3);
        expect(fields[1].getBoundingClientRect().top).toBeGreaterThan(fields[0].getBoundingClientRect().bottom);
        expect(fields[2].getBoundingClientRect().top).toBeGreaterThan(fields[1].getBoundingClientRect().bottom);
        fields.forEach((field, i) => expect(Math.abs(field.getBoundingClientRect().top - sourceFields[i].getBoundingClientRect().top)).toBeLessThan(1));
        expect(root.querySelector('#mapping-rules-heading').tagName).toBe('H2');
        expect(root.querySelector('#mapping-rules-heading').textContent).toBe('Mapping Rules');
        expect(root.querySelector('.editor-heading .mapping-title')).not.toBeNull();
        expect(root.querySelector('.editor-heading .mapping-tag')).toBeNull();
    });

    for (const create of [false, true]) {
        it(`selects the target namespace and validates names there before ${create ? 'creating' : 'saving'}`, async () => {
            catalog.namespaces.set(new Map([
                [1, {id: 1, name: 'public', dataModel: DataModel.RELATIONAL, caseSensitive: false}],
                [2, {id: 2, name: 'reporting', dataModel: DataModel.RELATIONAL, caseSensitive: true}],
                [3, {id: 3, name: 'documents', dataModel: DataModel.DOCUMENT, caseSensitive: false}]
            ]));
            catalog.entities.set(new Map([[51, {id: 51, name: 'customers', namespaceId: 2}]]));
            if (create) {
                route.snapshot.data = {create: true};
                mappings.getDraft.and.returnValue(of({...detail, mappingId: -1, mappingName: 'New mapping', revision: 'draft'}));
                route.paramMap.next(convertToParamMap({}));
                route.queryParamMap.next(convertToParamMap({adapterId: '7', targetEntityId: '50'}));
                spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
            }
            fixture.detectChanges();
            await fixture.whenStable();
            const root: HTMLElement = fixture.nativeElement;
            const select = root.querySelector<HTMLSelectElement>('#target-namespace');
            expect(Array.from(select.options, option => option.textContent.trim())).toEqual(['public', 'reporting']);
            select.selectedIndex = 1;
            select.dispatchEvent(new Event('change'));
            fixture.detectChanges();
            expect(component.form.get('targetNamespaceId').value).toBe(2);
            expect(component.targetModel).toBe(DataModel.RELATIONAL);
            expect(root.querySelector('#target-model').textContent).toContain('Data model: Relational');
            expect(root.querySelector('#table-name-error').textContent).toContain('already exists');
            expect(component.canSave).toBeFalse();
            component.form.get('logicalTableName').setValue('Customers');
            fixture.detectChanges();
            expect(root.querySelector('#table-name-error')).toBeNull();
            expect(component.canSave).toBeTrue();
            expect(mappings.update).not.toHaveBeenCalled();
            expect(mappings.create).not.toHaveBeenCalled();
            const save = create ? mappings.create : mappings.update;
            save.and.returnValue(of({...detail, namespaceId: 2, namespaceName: 'reporting', namespaceCaseSensitive: true, logicalTableName: 'Customers'}));
            component.save();
            expect(save.calls.mostRecent().args[0].targetNamespaceId).toBe(2);
            expect(component.detail.namespaceName).toBe('reporting');
            expect(component.dirty).toBeFalse();
        });
    }

    it('blocks saving a removed namespace and derives the model from the current catalog', () => {
        catalog.namespaces.set(new Map([[2, {id: 2, name: 'reporting', dataModel: DataModel.RELATIONAL, caseSensitive: false}]]));
        component.form.get('targetNamespaceId').setValue(2);
        expect(component.canSave).toBeTrue();
        catalog.namespaces.set(new Map([[2, {id: 2, name: 'reporting', dataModel: DataModel.DOCUMENT, caseSensitive: false}]]));
        catalog.listener.set({});
        fixture.detectChanges();
        expect(component.targetModel).toBe(DataModel.DOCUMENT);
        expect(component.canSave).toBeFalse();
        expect(fixture.nativeElement.querySelector('#target-namespace-error').textContent).toContain('relational namespace');
    });

    it('does not confirm a lost save response with the wrong target namespace', () => {
        catalog.namespaces.set(new Map([[2, {id: 2, name: 'reporting', dataModel: DataModel.RELATIONAL, caseSensitive: false}]]));
        component.form.get('targetNamespaceId').setValue(2);
        mappings.update.and.returnValue(throwError(() => ({status: 0})));
        mappings.getMapping.and.returnValue(of(detail));
        component.save();
        expect(component.saveError.code).toBe('SAVE_UNCONFIRMED');
        expect(component.form.get('targetNamespaceId').value).toBe(2);
        expect(toast.success).not.toHaveBeenCalled();
    });

    it('saves all column IDs together, adopts canonical names and refreshes the catalog', () => {
        component.form.get('mappingName').setValue('Customers');
        const saved = {...detail, mappingName: 'Customers', revision: 'saved'};
        mappings.update.and.returnValue(of(saved));
        component.save();
        expect(mappings.update.calls.mostRecent().args[0]).toEqual({
            adapterId: 7, mappingId: 31, expectedRevision: 'original', mappingName: 'Customers', logicalTableName: 'customers', targetNamespaceId: 1,
            columns: [{logicalColumnId: 101, logicalName: 'id', included: true}, {logicalColumnId: 102, logicalName: 'name', included: true}]
        });
        expect(component.dirty).toBeFalse();
        expect(component.detail.revision).toBe('saved');
        expect(catalog.getSnapshot).toHaveBeenCalled();
    });

    for (const mode of ['adapter', 'global', 'create']) {
        it(`validates duplicate mapping names while typing in the ${mode} editor before saving`, () => {
            const other = {...detail, mappingId: 32, adapterId: 8, adapterName: 'other_adapter', namespaceName: 'other_namespace',
                mappingName: 'Existing name'};
            mappings.getMappings.and.returnValue(of({mappings: [detail, other]}));
            if (mode === 'create') {
                route.snapshot.data = {create: true};
                mappings.getDraft.and.returnValue(of({...detail, mappingId: -1, mappingName: 'Existing name', revision: 'draft'}));
                route.paramMap.next(convertToParamMap({}));
                route.queryParamMap.next(convertToParamMap({adapterId: '7', targetEntityId: '50'}));
            } else if (mode === 'global') {
                route.paramMap.next(convertToParamMap({mappingId: '31'}));
            } else {
                component.refreshSummaries();
                expect(sidebar.setNodes.calls.mostRecent().args[0][0].children.map(node => node.name)).toEqual(['Import']);
            }
            fixture.detectChanges();
            const root: HTMLElement = fixture.nativeElement;
            component.startRename();
            fixture.detectChanges();
            const input = root.querySelector<HTMLInputElement>('#mapping-name');
            input.value = ' existing NAME ';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();
            const feedback = root.querySelector<HTMLElement>('#mapping-name-error');
            expect(feedback.tagName).toBe('C-FORM-FEEDBACK');
            expect(feedback.textContent).toContain('A mapping with this name already exists.');
            expect(getComputedStyle(feedback).display).not.toBe('none');
            expect(input.classList).toContain('is-invalid');
            expect(root.querySelector<HTMLButtonElement>('button[type="submit"]').disabled).toBeTrue();
            expect(root.querySelector('[role="alert"]')).toBeNull();
            component.save();
            expect(mappings.create).not.toHaveBeenCalled();
            expect(mappings.update).not.toHaveBeenCalled();

            input.value = 'Unique name';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();
            expect(root.querySelector('#mapping-name-error')).toBeNull();
            expect(input.classList).not.toContain('is-invalid');
            expect(root.querySelector<HTMLButtonElement>('button[type="submit"]').disabled).toBeFalse();
        });
    }

    it('keeps the current mapping name valid when it belongs only to this mapping', () => {
        mappings.getMappings.and.returnValue(of({mappings: [detail]}));
        component.refreshSummaries();
        component.columns.at(0).get('included').setValue(false);
        fixture.detectChanges();
        expect(component.form.get('mappingName').valid).toBeTrue();
        expect(fixture.nativeElement.querySelector('#mapping-name-error')).toBeNull();
        expect(component.canSave).toBeTrue();
    });

    it('rejects the unchanged name when another mapping has the same name', () => {
        mappings.getMappings.and.returnValue(of({mappings: [detail, {...detail, mappingId: 32}]}));
        component.refreshSummaries();
        component.columns.at(0).get('included').setValue(false);
        fixture.detectChanges();
        expect(component.form.get('mappingName').hasError('duplicateMappingName')).toBeTrue();
        expect(fixture.nativeElement.querySelector('#mapping-name-error').textContent).toContain('A mapping with this name already exists.');
        expect(component.canSave).toBeFalse();
    });

    it('revalidates when names load or change and requires a successful name-list load before saving', () => {
        const response = new Subject<{mappings: MappingDetail[]}>();
        mappings.getMappings.and.returnValue(response);
        component.refreshSummaries();
        component.form.get('mappingName').setValue('Existing name');
        expect(component.canSave).toBeFalse();
        response.next({mappings: [detail, {...detail, mappingId: 32, mappingName: 'Existing name'}]});
        expect(component.form.get('mappingName').hasError('duplicateMappingName')).toBeTrue();
        response.next({mappings: [detail]});
        expect(component.canSave).toBeTrue();
        response.error(new Error('Cannot load names'));
        expect(component.canSave).toBeFalse();
        mappings.getMappings.and.returnValue(of({mappings: [detail]}));
        component.refreshSummaries();
        expect(component.canSave).toBeTrue();
    });

    for (const create of [false, true]) {
        it(`shows duplicate mapping names below the name field during ${create ? 'creation' : 'renaming'} and allows correction`, () => {
            spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
            if (create) {
                route.snapshot.data = {create: true};
                mappings.getDraft.and.returnValue(of({...detail, mappingId: -1, revision: 'draft'}));
                route.paramMap.next(convertToParamMap({}));
                route.queryParamMap.next(convertToParamMap({adapterId: '7', targetEntityId: '50'}));
            }
            const save = create ? mappings.create : mappings.update;
            save.and.returnValue(throwError(() => ({status: 400, error: {
                code: 'VALIDATION', message: 'Correct the highlighted mapping fields.',
                fieldErrors: {mappingName: 'A mapping with this name already exists.'}
            }})));
            component.form.get('mappingName').setValue('Existing name');
            component.save();
            fixture.detectChanges();
            const root: HTMLElement = fixture.nativeElement;
            expect(root.querySelector('#mapping-name-error').textContent).toContain('A mapping with this name already exists.');
            expect(root.querySelector('#mapping-name').classList).toContain('is-invalid');
            expect(root.querySelector<HTMLInputElement>('#mapping-name').value).toBe('Existing name');
            expect(root.querySelector('[role="alert"]')).toBeNull();
            expect(component.canSave).toBeFalse();
            expect(component.conflict).toBeFalse();
            expect(toast.success).not.toHaveBeenCalled();

            component.form.get('mappingName').setValue('Unique name');
            fixture.detectChanges();
            expect(root.querySelector('#mapping-name-error')).toBeNull();
            expect(root.querySelector('#mapping-name').classList).not.toContain('is-invalid');
            expect(component.canSave).toBeTrue();
            save.and.returnValue(of({...detail, mappingName: 'Unique name', revision: 'saved'}));
            component.save();
            expect(save).toHaveBeenCalledTimes(2);
            expect(component.detail.mappingName).toBe('Unique name');
            expect(component.saveError).toBeNull();
        });
    }

    it('preserves draft values when another editor changed the mapping', () => {
        component.form.get('mappingName').setValue('My draft');
        mappings.update.and.returnValue(throwError(() => ({status: 409, error: {code: 'REVISION', message: 'Reload'}})));
        component.save();
        expect(component.form.get('mappingName').value).toBe('My draft');
        expect(component.dirty).toBeTrue();
        expect(component.canSave).toBeFalse();
        expect(component.conflict).toBeTrue();
        expect(toast.success).not.toHaveBeenCalled();
    });

    it('shows duplicate field errors without treating the draft as a stale revision', () => {
        component.form.get('mappingName').setValue('Existing name');
        mappings.update.and.returnValue(throwError(() => ({status: 409, error: {
            code: 'DUPLICATE', message: 'A mapping with this name already exists.',
            fieldErrors: {mappingName: 'Choose a unique mapping name.'}
        }})));
        component.save();
        fixture.detectChanges();
        expect(component.conflict).toBeFalse();
        expect(component.showSaveError).toBeFalse();
        expect(fixture.nativeElement.querySelector('#mapping-name-error').textContent).toContain('Choose a unique mapping name.');
        component.form.get('mappingName').setValue('Unique name');
        expect(component.canSave).toBeTrue();
    });

    it('uses field feedback for a missing target namespace', () => {
        component.saveError = {code: 'MISSING', message: 'Choose an existing target namespace.',
            fieldErrors: {targetNamespaceId: 'This namespace is no longer available.'}};
        expect(component.showSaveError).toBeFalse();
    });

    it('keeps confirmed saves separate from a catalog refresh failure', () => {
        component.form.get('mappingName').setValue('Saved');
        mappings.update.and.returnValue(of({...detail, mappingName: 'Saved'}));
        catalog.getSnapshot.and.returnValue(throwError(() => new Error('offline')));
        component.save();
        expect(component.refreshError).toBeTrue();
        expect(component.dirty).toBeFalse();
        expect(component.saveError).toBeNull();
    });

    it('reconciles a lost save response without automatically retrying the mutation', () => {
        component.form.get('mappingName').setValue('Saved');
        mappings.update.and.returnValue(throwError(() => ({status: 0})));
        mappings.getDetail.and.returnValue(of({...detail, mappingName: 'Saved', revision: 'saved'}));
        component.save();
        expect(mappings.update).toHaveBeenCalledTimes(1);
        expect(component.detail.revision).toBe('saved');
        expect(component.dirty).toBeFalse();
    });

    it('asks before navigation and preserves changes when the user keeps editing', async () => {
        component.form.get('mappingName').setValue('Draft');
        const leaving = component.canDeactivate();
        expect(component.confirmVisible).toBeTrue();
        component.answerConfirmation(false);
        expect(await leaving).toBeFalse();
        expect(component.dirty).toBeTrue();
        const discarding = component.canDeactivate();
        component.answerConfirmation(true);
        expect(await discarding).toBeTrue();
    });

    it('never sends updates for a read-only mapping', () => {
        component.detail.editable = false;
        component.form.get('mappingName').setValue('Changed');
        component.save();
        expect(mappings.update).not.toHaveBeenCalled();
    });

    it('saves selection while retaining excluded rows and disables their target editors', async () => {
        const checkbox: HTMLInputElement = fixture.nativeElement.querySelector('.rules-table tbody input[type="checkbox"]');
        checkbox.click();
        fixture.detectChanges();
        expect(component.includedCount).toBe(1);
        expect(component.canSave).toBeTrue();
        expect(component.columns.at(0).get('logicalName').disabled).toBeTrue();
        expect(fixture.nativeElement.querySelectorAll('.rules-table tbody tr').length).toBe(2);
        expect(fixture.nativeElement.querySelector('[aria-label="Include all fields"]').indeterminate).toBeTrue();
        const saved = {...detail, revision: 'selected', rules: [detail.rules[1]],
            columns: detail.columns.map((column, index) => ({...column, included: index === 1}))};
        mappings.update.and.returnValue(of(saved));
        component.save();
        expect(mappings.update.calls.mostRecent().args[0].columns).toEqual([
            {logicalColumnId: 101, logicalName: 'id', included: false},
            {logicalColumnId: 102, logicalName: 'name', included: true}
        ]);
        expect(component.dirty).toBeFalse();
        mappings.getDetail.and.returnValue(of(saved));
        await component.reloadSaved();
        expect(component.columns.at(0).get('included').value).toBeFalse();
        component.columns.at(0).get('included').setValue(true);
        expect(component.columns.at(0).get('logicalName').enabled).toBeTrue();
        expect(component.columns.at(0).get('logicalName').value).toBe('id');
        expect(component.canSave).toBeTrue();
    });

    it('requires at least one field and allows the selection to be corrected', () => {
        component.setAllIncluded(false);
        fixture.detectChanges();
        expect(component.includedCount).toBe(0);
        expect(component.columns.hasError('noIncludedFields')).toBeTrue();
        expect(component.canSave).toBeFalse();
        expect(fixture.nativeElement.textContent).toContain('Include at least one field');
        component.setAllIncluded(true);
        expect(component.canSave).toBeFalse();
        expect(component.columns.hasError('noIncludedFields')).toBeFalse();
        expect(component.includedCount).toBe(2);
        expect(component.dirty).toBeFalse();
        expect(component.columns.at(0).get('logicalName').enabled).toBeTrue();
    });

    it('shows the retained conversion disabled when its column is excluded and after reloading', async () => {
        detail.availableRules.push({type: 'REL_CONVERT_COLUMN', label: 'Convert'});
        detail.rules[1].type = 'REL_CONVERT_COLUMN';
        detail.columns[1] = {...detail.columns[1], type: 'DECIMAL', typeDisplay: 'DECIMAL(10, 2)', precision: 10, scale: 2,
            targetTypeOptions: ['VARCHAR', 'DECIMAL'],
            physicalReferences: [{allocationId: 60, physicalEntityId: 70, physicalColumnId: 102, physicalName: 'name',
                physicalPosition: 2, typeDisplay: 'DECIMAL(10, 2)', type: 'DECIMAL', precision: 10, scale: 2, nullable: true}]};
        detail.typeParameters = {DECIMAL: {minPrecision: 1, maxPrecision: 19, defaultPrecision: 19, maxScale: 19, defaultScale: 0}};
        await component.reloadSaved();
        fixture.detectChanges();
        const root: HTMLElement = fixture.nativeElement;
        const rule = () => root.querySelector<HTMLSelectElement>('[aria-label="Rule for name"]');
        const type = () => root.querySelector<HTMLSelectElement>('[aria-label="Target type for name"]');
        const include = () => root.querySelector<HTMLInputElement>('[aria-label="Include name"]');
        expect(rule().value).toBe('REL_CONVERT_COLUMN');
        expect(rule().disabled).toBeFalse();

        component.columns.at(1).get('targetPrecision').setValue(12);
        include().click();
        fixture.detectChanges();
        expect(rule().selectedOptions[0].text).toBe('Convert');
        expect(rule().disabled).toBeTrue();
        expect(type().value).toBe('DECIMAL');
        expect(type().selectedOptions[0].text).toBe('DECIMAL(12, 2)');
        expect(type().disabled).toBeTrue();

        const saved = {...detail, revision: 'excluded', rules: [detail.rules[0]], excludedColumnRules: {102: 'REL_CONVERT_COLUMN'},
            columns: [detail.columns[0], {...detail.columns[1], included: false}]};
        mappings.update.and.returnValue(of(saved));
        component.save();
        expect(mappings.update.calls.mostRecent().args[0].columns[1]).toEqual({logicalColumnId: 102, logicalName: 'name', included: false});
        mappings.getDetail.and.returnValue(of(saved));
        await component.reloadSaved();
        fixture.detectChanges();
        expect(rule().value).toBe('REL_CONVERT_COLUMN');
        expect(rule().disabled).toBeTrue();
        expect(type().selectedOptions[0].text).toBe('DECIMAL(10, 2)');

        include().click();
        fixture.detectChanges();
        expect(rule().value).toBe('REL_CONVERT_COLUMN');
        expect(rule().disabled).toBeFalse();
        expect(type().value).toBe('DECIMAL');
        expect(type().disabled).toBeFalse();
        component.save();
        expect(mappings.update.calls.mostRecent().args[0].columns[1]).toEqual({
            logicalColumnId: 102, logicalName: 'name', included: true, ruleType: 'REL_CONVERT_COLUMN'
        });
    });

    it('does not validate or save draft names for excluded fields', () => {
        component.columns.at(0).get('logicalName').setValue('invalid name');
        expect(component.form.invalid).toBeTrue();
        component.columns.at(0).get('included').setValue(false);
        expect(component.form.valid).toBeTrue();
        mappings.update.and.returnValue(of({...detail, rules: [detail.rules[1]],
            columns: detail.columns.map((column, index) => ({...column, included: index === 1}))}));
        component.save();
        expect(mappings.update.calls.mostRecent().args[0].columns[0]).toEqual({
            logicalColumnId: 101, logicalName: 'id', included: false
        });
    });

    it('does not confirm a lost response when names match but inclusion does not', () => {
        component.columns.at(0).get('included').setValue(false);
        mappings.update.and.returnValue(throwError(() => ({status: 0})));
        mappings.getDetail.and.returnValue(of(detail));
        component.save();
        expect(component.saveError.code).toBe('SAVE_UNCONFIRMED');
        expect(component.dirty).toBeTrue();
        expect(component.columns.at(0).get('included').value).toBeFalse();
        expect(toast.success).not.toHaveBeenCalled();
    });

    it('displays saved rule, conversion type and namespace selections after loading and reloading', () => {
        loadConversionField();
        detail.rules[0].type = 'REL_CONVERT_COLUMN';
        detail.columns[0] = {...detail.columns[0], type: 'DECIMAL', typeDisplay: 'DECIMAL(10, 2)', precision: 10, scale: 2};
        detail.namespaceId = 2;
        detail.namespaceName = 'reports';
        catalog.namespaces.set(new Map([...catalog.namespaces(), [2, {id: 2, name: 'reports', dataModel: DataModel.RELATIONAL, caseSensitive: false}]]));
        for (let reload = 0; reload < 2; reload++) {
            route.paramMap.next(convertToParamMap({adapterId: '7', mappingId: '31'}));
            fixture.detectChanges();
            const root: HTMLElement = fixture.nativeElement;
            expect(root.querySelector<HTMLSelectElement>('[aria-label="Rule for id"]').selectedOptions[0].text).toBe('Convert');
            expect(root.querySelector<HTMLSelectElement>('[aria-label="Target type for id"]').selectedOptions[0].value).toBe('DECIMAL');
            expect(root.querySelector<HTMLSelectElement>('#target-namespace').selectedOptions[0].text.trim()).toBe('reports');
            expect(component.columns.at(0).get('ruleType').value).toBe('REL_CONVERT_COLUMN');
            expect(component.columns.at(0).get('targetType').value).toBe('DECIMAL');
        }
    });

    it('uses backend rule options and keeps type and nullability separate without redundant tabs', async () => {
        detail.availableRules[0].label = 'Server copy label';
        fixture.detectChanges();
        await fixture.whenStable();
        const root: HTMLElement = fixture.nativeElement;
        const rule = root.querySelector('.rule-label');
        expect(rule.textContent).toContain('Server copy label');
        expect(root.querySelector('[role="tablist"]')).toBeNull();
        expect(root.querySelectorAll('.rules-table').length).toBe(1);
        expect(Array.from(root.querySelectorAll('.rules-group-headings th'), header => header.textContent.trim())).toEqual(['Source Fields', 'Target Fields']);
        expect(root.querySelector<HTMLTableCellElement>('th.include-column').rowSpan).toBe(1);
        expect(Array.from(root.querySelectorAll('[scope="colgroup"]'), header => (header as HTMLTableCellElement).colSpan)).toEqual([5, 4]);
        expect(Array.from(root.querySelectorAll('.rules-table thead tr:nth-child(2) th'), header => header.textContent.trim())).toEqual([
            'Inc.', 'PK', 'Name', 'Type', 'Nullable', 'Rule', 'Name', 'Type', 'Check', 'Nullable'
        ]);
        expect(root.textContent).not.toContain('Choose the fields to include and edit their target names.');
        expect(root.textContent).not.toContain('Type conversion and nullable editing are not available yet.');
        expect(root.textContent).not.toContain('Saving updates the fields and names available in queries.');
        expect(root.querySelector<HTMLInputElement>('[aria-label="Nullable id"]').checked).toBeFalse();
        expect(root.querySelector<HTMLInputElement>('[aria-label="Nullable name"]').checked).toBeTrue();
        expect(root.querySelector<HTMLInputElement>('[aria-label="Nullable name"]').disabled).toBeTrue();
    });

    it('sends a new target type when Convert is selected and edits nullability independently', () => {
        spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
        route.snapshot.data = {create: true};
        const draft = {
            ...detail, mappingId: -1, mappingName: 'Converted import', logicalTableName: 'converted', revision: 'draft',
            availableRules: [...detail.availableRules, {type: 'REL_CONVERT_COLUMN', label: 'Convert source value'}],
            columns: [{...detail.columns[0], physicalReferences: [{allocationId: 60, physicalEntityId: 70, physicalColumnId: 101,
                physicalName: 'id', physicalPosition: 1, typeDisplay: 'BIGINT', nullable: false, primary: true}]},
                {...detail.columns[1], type: 'VARCHAR', targetTypeOptions: ['VARCHAR', 'INTEGER']}]
        };
        draft.availableRules[0].label = 'Server copy label';
        mappings.getDraft.and.returnValue(of(draft));
        route.paramMap.next(convertToParamMap({}));
        route.queryParamMap.next(convertToParamMap({adapterId: '7', targetEntityId: '50'}));
        fixture.detectChanges();
        const root: HTMLElement = fixture.nativeElement;
        expect(root.querySelectorAll('.source-key .icon-key').length).toBe(1);
        expect(root.querySelector('.rules-table tbody .source-key .icon-key').getAttribute('aria-label')).toBe('Primary key');
        const rule = root.querySelector<HTMLSelectElement>('[aria-label="Rule for name"]');
        const type = root.querySelector<HTMLSelectElement>('[aria-label="Target type for name"]');
        const nullable = root.querySelector<HTMLInputElement>('[aria-label="Nullable name"]');
        expect(rule.value).toBe('REL_COPY_COLUMN');
        expect(Array.from(rule.options, option => option.text)).toEqual(['Server copy label', 'Convert source value']);
        expect(type.disabled).toBeTrue();
        expect(nullable.disabled).toBeFalse();
        nullable.click();
        expect(rule.value).toBe('REL_COPY_COLUMN');
        rule.value = 'REL_CONVERT_COLUMN';
        rule.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        expect(type.disabled).toBeFalse();
        expect(nullable.checked).toBeFalse();
        type.value = 'INTEGER';
        type.dispatchEvent(new Event('change'));
        mappings.create.and.returnValue(of({...draft, mappingId: 32, revision: 'saved'}));
        component.save();
        expect(mappings.create.calls.mostRecent().args[0].columns[1]).toEqual({
            logicalColumnId: 102, logicalName: 'name', included: true, targetType: 'INTEGER', targetNullable: false, ruleType: 'REL_CONVERT_COLUMN'
        });
    });

    it('restores source type parameters on Copy and keeps a nullability-only edit on reload', () => {
        detail.availableRules.push({type: 'REL_CONVERT_COLUMN', label: 'Convert'});
        detail.rules[1].type = 'REL_CONVERT_COLUMN';
        detail.columns[1] = {...detail.columns[1], type: 'DECIMAL', typeDisplay: 'DECIMAL(10, 2)', precision: 10, scale: 2,
            targetTypeOptions: ['DECIMAL', 'VARCHAR'],
            physicalReferences: [{allocationId: 60, physicalEntityId: 70, physicalColumnId: 102, physicalName: 'name',
                physicalPosition: 2, typeDisplay: 'DECIMAL(8) NOT NULL', type: 'DECIMAL', precision: 8, nullable: false}]};
        detail.typeParameters = {DECIMAL: {minPrecision: 1, maxPrecision: 19, defaultPrecision: 19, maxScale: 19, defaultScale: 0}};
        route.paramMap.next(convertToParamMap({adapterId: '7', mappingId: '31'}));
        fixture.detectChanges();
        const root: HTMLElement = fixture.nativeElement;
        const rule = root.querySelector<HTMLSelectElement>('[aria-label="Rule for name"]');
        const type = root.querySelector<HTMLSelectElement>('[aria-label="Target type for name"]');
        const nullable = root.querySelector<HTMLInputElement>('[aria-label="Nullable name"]');
        expect(rule.value).toBe('REL_CONVERT_COLUMN');
        expect(type.disabled).toBeFalse();
        rule.value = 'REL_COPY_COLUMN';
        rule.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        expect(type.disabled).toBeTrue();
        expect(nullable.checked).toBeTrue();
        expect(root.querySelector('#target-precision-102')).toBeNull();

        mappings.update.and.returnValue(of({...detail, revision: 'saved', rules: [detail.rules[0], {type: 'REL_COPY_COLUMN', targetLogicalColumnId: 102}],
            columns: [detail.columns[0],
            {...detail.columns[1], typeDisplay: 'DECIMAL(8)', precision: 8, scale: null}]}));
        component.save();
        expect(mappings.update.calls.mostRecent().args[0].columns[1]).toEqual({
            logicalColumnId: 102, logicalName: 'name', included: true, targetType: 'DECIMAL', targetPrecision: 8, targetScale: -2147483648, ruleType: 'REL_COPY_COLUMN'
        });
        fixture.detectChanges();
        expect(root.querySelector<HTMLSelectElement>('[aria-label="Rule for name"]').value).toBe('REL_COPY_COLUMN');
        expect(root.querySelector<HTMLInputElement>('[aria-label="Nullable name"]').checked).toBeTrue();
        root.querySelector<HTMLInputElement>('[aria-label="Nullable name"]').click();
        component.save();
        expect(mappings.update.calls.mostRecent().args[0].columns[1]).toEqual({
            logicalColumnId: 102, logicalName: 'name', included: true, targetNullable: false, ruleType: 'REL_COPY_COLUMN'
        });
    });

    it('edits a saved target and verifies type parameters after a lost response', () => {
        detail.availableRules.push({type: 'REL_CONVERT_COLUMN', label: 'Convert'});
        detail.columns[1] = {...detail.columns[1], type: 'VARCHAR', precision: 40, targetTypeOptions: ['VARCHAR', 'DECIMAL'],
            physicalReferences: [{allocationId: 60, physicalEntityId: 70, physicalColumnId: 102, physicalName: 'name',
                physicalPosition: 2, typeDisplay: 'VARCHAR(40)', type: 'VARCHAR', precision: 40, nullable: true}]};
        detail.typeParameters = {DECIMAL: {minPrecision: 1, maxPrecision: 19, defaultPrecision: 19, maxScale: 19, defaultScale: 0}};
        route.paramMap.next(convertToParamMap({adapterId: '7', mappingId: '31'}));
        fixture.detectChanges();
        const row = component.columns.at(1);
        row.get('ruleType').setValue('REL_CONVERT_COLUMN');
        row.get('targetType').setValue('DECIMAL');
        row.get('targetPrecision').setValue(10);
        row.get('targetScale').setValue(11);
        expect(component.canSave).toBeFalse();
        row.get('targetScale').setValue(2);
        row.get('targetNullable').setValue(false);
        mappings.update.and.returnValue(throwError(() => ({status: 0})));
        mappings.getDetail.and.returnValue(of({...detail, revision: 'saved',
            columns: [detail.columns[0], {...detail.columns[1], type: 'DECIMAL', precision: 10, scale: 3, nullable: false}]}));
        component.save();
        expect(mappings.update.calls.mostRecent().args[0].columns[1]).toEqual({
            logicalColumnId: 102, logicalName: 'name', included: true, targetType: 'DECIMAL', targetPrecision: 10, targetScale: 2, targetNullable: false,
            ruleType: 'REL_CONVERT_COLUMN'
        });
        expect(component.saveError.code).toBe('SAVE_UNCONFIRMED');
    });

    it('spans each target over its physical sources when validation wraps', () => {
        detail.columns[0].physicalReferences = [60, 61].map(allocationId => ({
            allocationId, physicalEntityId: 70, physicalColumnId: 101, physicalName: 'source_scores_' + allocationId,
            physicalPosition: 4, typeDisplay: 'SMALLINT ARRAY(8,2) NOT NULL', nullable: false, primary: allocationId === 60
        }));
        component.columns.at(0).get('logicalName').setValue('invalid name');
        fixture.detectChanges();
        const root: HTMLElement = fixture.nativeElement;
        const groups = root.querySelectorAll('.rules-table tbody');
        expect(groups[0].querySelectorAll('tr').length).toBe(2);
        const keyCells = groups[0].querySelectorAll('.source-key');
        expect(keyCells[0].querySelector('.icon-key')).not.toBeNull();
        expect(keyCells[1].querySelector('.icon-key')).toBeNull();
        expect(groups[0].querySelectorAll('.target-name').length).toBe(1);
        expect(groups[0].querySelector<HTMLTableCellElement>('.target-name').rowSpan).toBe(2);
        expect(groups[0].querySelector('c-form-feedback')).not.toBeNull();
        const assertAlignment = () => {
            groups.forEach(group => {
                const sourceBounds = group.getBoundingClientRect();
                const targetBounds = group.querySelector('.target-name').getBoundingClientRect();
                expect(sourceBounds.height).toBeGreaterThan(0);
                expect(Math.abs(sourceBounds.top - targetBounds.top)).toBeLessThan(1);
                expect(Math.abs(sourceBounds.bottom - targetBounds.bottom)).toBeLessThan(1);
            });
        };
        root.style.width = '1200px';
        assertAlignment();
        root.style.width = '600px';
        assertAlignment();
        expect(root.querySelector('.table-responsive').scrollWidth).toBeGreaterThan(root.querySelector('.table-responsive').clientWidth);
        const sourceInputs = root.querySelectorAll<HTMLInputElement>('.source-cell input');
        expect(Array.from(sourceInputs).every(input => input.disabled)).toBeTrue();
    });
});
