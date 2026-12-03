import {CommonModule} from '@angular/common';
import {NO_ERRORS_SCHEMA, signal} from '@angular/core';
import {ComponentFixture, discardPeriodicTasks, fakeAsync, TestBed, tick} from '@angular/core/testing';
import {FormsModule, ReactiveFormsModule, Validators} from '@angular/forms';
import {Router} from '@angular/router';
import {EMPTY} from 'rxjs';
import {IndexMethodModel, IndexParameterModel} from '../../../components/data-view/models/result-set.model';
import {ToasterService} from '../../../components/toast-exposer/toaster.service';
import {ColumnModel, DeployMode, NamespaceModel} from '../../../models/catalog.model';
import {CatalogService} from '../../../services/catalog.service';
import {ConfigService} from '../../../services/config.service';
import {ValuePipe} from '../../../pipes/pipes';
import {CrudService} from '../../../services/crud.service';
import {DbmsTypesService} from '../../../services/dbms-types.service';
import {WebuiSettingsService} from '../../../services/webui-settings.service';
import {AdapterModel, AdapterType} from '../../adapters/adapter.model';
import {EditColumnsComponent} from './edit-columns.component';

describe('EditColumnsComponent index creation', () => {
    let fixture: ComponentFixture<EditColumnsComponent>;
    let component: EditColumnsComponent;
    let createIndex: jasmine.Spy;

    function arrayColumn(id: number, name: string, type: string, elementsNullable?: boolean): ColumnModel {
        return {
            id, name, entityId: 7, type: {name: type, signatures: 0}, collectionsType: {name: 'ARRAY', signatures: 0},
            elementsNullable, dimension: 1, cardinality: 16, nullable: true, position: id, unique: false,
            precision: null, scale: null, defaultValue: null
        };
    }

    function vectorMethod(name: string, metrics: string[], integers: Record<string, string>): IndexMethodModel {
        const parameters: IndexParameterModel[] = [
            {name: 'metric', displayName: 'Metric', type: 'ENUM', options: metrics, defaultValue: 'L2'},
            ...Object.entries(integers).map(([key, defaultValue]) => ({
                name: key, displayName: key, type: 'INTEGER', options: null, defaultValue
            }))
        ];
        return {name, displayName: name, category: 'VECTOR', parameters};
    }

    const btree = new IndexMethodModel('btree', 'B-tree');
    const hash = new IndexMethodModel('hash', 'Hash');
    const hnsw = vectorMethod('hnsw', ['L1', 'L2', 'COSINE', 'INNER_PRODUCT', 'JACCARD', 'HAMMING'], {m: '16', ef_construction: '64'});
    const ivfflat = vectorMethod('ivfflat', ['L2', 'COSINE', 'INNER_PRODUCT', 'HAMMING'], {lists: '100'});
    const columns = [
        {...arrayColumn(1, 'id', 'INTEGER'), collectionsType: null, dimension: null, cardinality: null},
        arrayColumn(2, 'embedding', 'FLOAT', false),
        arrayColumn(3, 'other_embedding', 'REAL', false),
        arrayColumn(4, 'bits', 'BOOLEAN', false),
        arrayColumn(5, 'counts', 'INTEGER', false),
        arrayColumn(6, 'unreported', 'FLOAT'),
        arrayColumn(7, 'nullable_elements', 'FLOAT', true)
    ];

    function selectStore(methods: IndexMethodModel[]) {
        const store = new AdapterModel('pg', 'PostgreSQL', new Map(), true, AdapterType.STORE, DeployMode.DOCKER);
        store.indexMethods = methods;
        component.onSelectingIndexStore(store);
    }

    function expectRequest(method: string, columnIds: number[], options: Record<string, string>) {
        component.addIndex();
        expect(createIndex).toHaveBeenCalledOnceWith(jasmine.objectContaining({
            namespaceId: 2, entityId: 7, storeUniqueName: 'pg', name: 'idx', method, columnIds, options
        }));
    }

    beforeEach(fakeAsync(() => {
        // The entity editor opens a WebSocket when constructed, independently of the index form.
        spyOn(window, 'WebSocket');
        createIndex = jasmine.createSpy('createIndex').and.returnValue(EMPTY);
        TestBed.configureTestingModule({
            declarations: [EditColumnsComponent, ValuePipe],
            imports: [CommonModule, FormsModule, ReactiveFormsModule],
            schemas: [NO_ERRORS_SCHEMA],
            teardown: {destroyAfterEach: true},
            providers: [
                {provide: CrudService, useValue: {
                    createIndex, getIndexes: () => EMPTY, getNameValidator: () => Validators.required,
                    getPartitionTypes: () => EMPTY, getGeneratedNames: () => EMPTY, getValidationClass: () => ''
                }},
                {provide: CatalogService, useValue: {
                    listener: signal({getConstraints: () => []}), getColumns: () => columns, getPrimaryKey: () => null,
                    getSynchronizedSourceFullName: () => null, supportsIdentityColumns: () => false,
                    getAdapter: () => null, getAllocColumns: () => [], getAllocsOfPlacement: () => []
                }},
                {provide: DbmsTypesService, useValue: {
                    getTypes: () => EMPTY, supportsPrecision: () => false, supportsScale: () => false,
                    numericTypes: () => [], booleanTypes: () => []
                }},
                {provide: ConfigService, useValue: {getConfig: () => EMPTY}},
                {provide: WebuiSettingsService, useValue: {getConnection: () => 'ws://localhost/', getSetting: () => 10000}},
                {provide: Router, useValue: {}},
                {provide: ToasterService, useValue: {}}
            ]
        });
        fixture = TestBed.createComponent(EditColumnsComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('currentTab', 'index');
        fixture.componentRef.setInput('placements', signal(null));
        fixture.componentRef.setInput('namespace', signal(new NamespaceModel(2, 'public')));
        fixture.componentRef.setInput('entityIn', {id: 7, modifiable: true});
        TestBed.flushEffects();
        selectStore([btree, hash, hnsw, ivfflat]);
        component.newIndexForm.controls.name.setValue('idx');
        discardPeriodicTasks();
    }));

    it('submits the first supported HNSW metric for a bit vector', () => {
        component.onIndexColumnChange('bits', true);
        expectRequest('hnsw', [4], {metric: 'JACCARD', m: '16', ef_construction: '64'});
    });

    it('submits the supported IVFFlat metric for a bit vector', () => {
        component.onIndexColumnChange('bits', true);
        component.newIndexForm.controls.method.setValue('ivfflat');
        expectRequest('ivfflat', [4], {metric: 'HAMMING', lists: '100'});
    });

    for (const name of ['counts', 'unreported', 'nullable_elements']) {
        it('offers regular indexes for ' + name, () => {
            component.onIndexColumnChange(name, true);
            expect(component.availableIndexMethods.map(method => method.name)).toEqual(['btree', 'hash']);
        });
    }

    it('keeps the selected regular index method when choosing a column', () => {
        component.newIndexForm.controls.method.setValue('hash');
        component.onIndexColumnChange('id', true);
        expectRequest('hash', [1], {});
    });

    it('keeps the method and custom options when selecting another compatible vector', () => {
        component.onIndexColumnChange('embedding', true);
        component.newIndexForm.controls.method.setValue('ivfflat');
        component.newIndexForm.patchValue({metric: 'COSINE', lists: 81});
        component.onIndexColumnChange('other_embedding', true);
        expectRequest('ivfflat', [3], {metric: 'COSINE', lists: '81'});
    });

    it('replaces an incompatible metric when switching from a float vector to bits', () => {
        component.onIndexColumnChange('other_embedding', true);
        component.newIndexForm.patchValue({metric: 'COSINE', m: 24});
        component.onIndexColumnChange('bits', true);
        expectRequest('hnsw', [4], {metric: 'JACCARD', m: '24', ef_construction: '64'});
    });

    it('keeps all selected columns for a composite B-tree on a store without vector methods', () => {
        selectStore([btree]);
        component.onIndexColumnChange('bits', true);
        component.onIndexColumnChange('id', true);
        expectRequest('btree', [4, 1], {});
    });

    it('does not send an index request when the store has no method for the selected column', () => {
        selectStore([hnsw]);
        component.onIndexColumnChange('id', true);
        expect(component.availableIndexMethods).toEqual([]);
        component.addIndex();
        expect(createIndex).not.toHaveBeenCalled();
    });

    it('blocks fractional and overflowing INTEGER options and sends a corrected whole number', () => {
        component.onIndexColumnChange('embedding', true);
        for (const invalid of [1.5, 2147483648]) {
            component.newIndexForm.controls.m.setValue(invalid);
            component.addIndex();
            expect(createIndex).not.toHaveBeenCalled();
        }
        component.newIndexForm.controls.m.setValue(24);
        expectRequest('hnsw', [2], {metric: 'L2', m: '24', ef_construction: '64'});
    });

    it('preserves invalid INTEGER input on blur, omits a cleared value and submits a corrected integer', fakeAsync(() => {
        const store = component.selectedStoreForIndex;
        fixture.componentRef.setInput('stores', signal([store]));
        fixture.componentRef.setInput('placements', signal([{adapterId: store.id}]));
        fixture.componentRef.setInput('addableStores', signal([]));
        fixture.detectChanges();
        tick();
        component.onIndexColumnChange('embedding', true);
        fixture.detectChanges();
        tick();
        const field: HTMLInputElement = fixture.nativeElement.querySelector('#m');
        const submit: HTMLButtonElement = field.form.querySelector('button[type=submit]');

        function enterAndSubmit(value: string) {
            field.focus();
            field.value = value;
            field.dispatchEvent(new Event('input'));
            field.blur();
            submit.click();
            fixture.detectChanges();
        }

        enterAndSubmit('1e');
        expect(createIndex).not.toHaveBeenCalled();
        expect(field.value).toBe('1e');
        expect(field.classList.contains('is-invalid')).toBe(true);

        enterAndSubmit('');
        expect(createIndex).toHaveBeenCalledOnceWith(jasmine.objectContaining({
            options: {metric: 'L2', ef_construction: '64'}
        }));
        createIndex.calls.reset();

        enterAndSubmit('+0024');
        expect(createIndex).toHaveBeenCalledOnceWith(jasmine.objectContaining({
            options: {metric: 'L2', m: '24', ef_construction: '64'}
        }));
    }));

    it('omits a cleared INTEGER parameter so the store can use its default', () => {
        component.onIndexColumnChange('embedding', true);
        component.newIndexForm.controls.m.setValue(null);
        expectRequest('hnsw', [2], {metric: 'L2', ef_construction: '64'});
    });
});
