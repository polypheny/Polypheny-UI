import {Component, Input, signal} from '@angular/core';
import {discardPeriodicTasks, fakeAsync, flush, TestBed} from '@angular/core/testing';
import {provideNoopAnimations} from '@angular/platform-browser/animations';
import {By} from '@angular/platform-browser';
import {RouterTestingModule} from '@angular/router/testing';
import {Subject} from 'rxjs';
import {ComponentsModule} from '../../components/components.module';
import {DataModel} from '../../models/ui-request.model';
import {MappingPreviewDialogComponent} from './mapping-preview-dialog.component';
import {CrudService} from '../../services/crud.service';
import {CatalogService} from '../../services/catalog.service';
import {DbmsTypesService} from '../../services/dbms-types.service';
import {WebuiSettingsService} from '../../services/webui-settings.service';
import {ToasterService} from '../../components/toast-exposer/toaster.service';
import {LeftSidebarService} from '../../components/left-sidebar/left-sidebar.service';
import {QueryType} from '../../components/data-view/models/result-set.model';

@Component({standalone: true, selector: 'app-data-view', template: 'Preview data'})
class PreviewDataViewStubComponent {
    @Input() result: any;
    @Input() config: any;
}

describe('MappingPreviewDialogComponent', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({imports: [MappingPreviewDialogComponent], providers: [provideNoopAnimations()]});
        TestBed.overrideComponent(MappingPreviewDialogComponent, {
            remove: {imports: [ComponentsModule]}, add: {imports: [PreviewDataViewStubComponent]}
        });
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        document.querySelectorAll('.modal-backdrop').forEach(backdrop => backdrop.remove());
    });

    for (const dataModel of [DataModel.RELATIONAL, DataModel.DOCUMENT]) {
        it(`displays ${dataModel} results through the read-only viewer without run controls`, () => {
            const fixture = TestBed.createComponent(MappingPreviewDialogComponent);
            const component = fixture.componentInstance;
            const request = new Subject<any>();
            component.open(request);
            fixture.detectChanges();
            expect(component.loading).toBeTrue();
            const result = {dataModel, header: [], data: []};
            request.next(result);
            fixture.detectChanges();
            const viewer = fixture.debugElement.query(By.directive(PreviewDataViewStubComponent)).componentInstance;
            expect(viewer.result).toBe(result);
            expect(viewer.config).toEqual(jasmine.objectContaining({create: false, update: false, delete: false,
                search: false, sort: false, hideCreateView: true, staticResult: true}));
            expect(Array.from(fixture.nativeElement.querySelectorAll('button'), (button: HTMLButtonElement) => button.textContent.trim())).toEqual(['Close']);
            component.close();
            expect(component.visible).toBeFalse();
            expect(request.observed).toBeFalse();
        });

        it(`moves the ${dataModel} preview by its header within the viewport and resets on reopening`, fakeAsync(() => {
            const fixture = TestBed.createComponent(MappingPreviewDialogComponent);
            const component = fixture.componentInstance;
            component.open(new Subject<any>());
            fixture.detectChanges();
            flush();
            fixture.detectChanges();
            const root: HTMLElement = fixture.nativeElement;
            const dialog = root.querySelector<HTMLElement>('.modal-dialog');
            const header = root.querySelector<HTMLElement>('.modal-header');
            const body = root.querySelector<HTMLElement>('.modal-body');
            const initial = dialog.getBoundingClientRect();
            const drag = (target: HTMLElement, dx: number, dy: number) => {
                const bounds = target.getBoundingClientRect();
                const x = bounds.left + 20;
                const y = bounds.top + 20;
                target.dispatchEvent(new MouseEvent('mousedown', {bubbles: true, button: 0, buttons: 1, detail: 1, clientX: x, clientY: y}));
                for (const step of [0.5, 1]) {
                    document.dispatchEvent(new MouseEvent('mousemove', {bubbles: true, buttons: 1, clientX: x + dx * step, clientY: y + dy * step}));
                }
                document.dispatchEvent(new MouseEvent('mouseup', {bubbles: true, button: 0, clientX: x + dx, clientY: y + dy}));
                fixture.detectChanges();
                flush();
                fixture.detectChanges();
            };

            drag(body, 40, 30);
            expect(dialog.getBoundingClientRect().left).toBeCloseTo(initial.left, 0);
            expect(dialog.getBoundingClientRect().top).toBeCloseTo(initial.top, 0);
            drag(header, 40, 30);
            const moved = dialog.getBoundingClientRect();
            expect(moved.left).toBeGreaterThan(initial.left);
            expect(moved.top).toBeGreaterThan(initial.top);
            expect(moved.width).toBeCloseTo(initial.width, 0);
            expect(moved.height).toBeCloseTo(initial.height, 0);
            expect(getComputedStyle(header).cursor).toBe('move');
            expect(getComputedStyle(dialog).resize).toBe('both');

            drag(header, -window.innerWidth * 2, -window.innerHeight * 2);
            expect(dialog.getBoundingClientRect().left).toBeGreaterThanOrEqual(-1);
            expect(dialog.getBoundingClientRect().top).toBeGreaterThanOrEqual(-1);
            drag(header, window.innerWidth * 2, window.innerHeight * 2);
            expect(dialog.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth + 1);
            expect(dialog.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight + 1);

            component.close();
            fixture.detectChanges();
            flush();
            component.open(new Subject<any>());
            fixture.detectChanges();
            flush();
            fixture.detectChanges();
            expect(dialog.getBoundingClientRect().left).toBeCloseTo(initial.left, 0);
            expect(dialog.getBoundingClientRect().top).toBeCloseTo(initial.top, 0);
            fixture.destroy();
            flush();
        }));
    }

    it('cancels closed previews and clears stale errors and results on reopening', () => {
        const fixture = TestBed.createComponent(MappingPreviewDialogComponent);
        const component = fixture.componentInstance;
        const first = new Subject<any>();
        component.open(first);
        component.close();
        first.next({data: ['stale']});
        expect(component.result).toBeNull();
        const second = new Subject<any>();
        component.open(second);
        second.error({error: {code: 'EXECUTION', message: 'Conversion failed', fieldErrors: {amount: 'Invalid number'}}});
        expect(component.fieldErrors).toEqual(['amount: Invalid number']);
        expect(component.loading).toBeFalse();
        component.open(new Subject<any>());
        expect(component.error).toBeNull();
        fixture.destroy();
        expect(component.visible).toBeFalse();
    });
});

describe('Mapping preview data presentation', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [MappingPreviewDialogComponent, RouterTestingModule],
            providers: [provideNoopAnimations(),
                {provide: CrudService, useValue: {}},
                {provide: CatalogService, useValue: {listener: signal(null), getEntities: () => [], getStores: () => []}},
                {provide: DbmsTypesService, useValue: {isMultimedia: () => false}},
                {provide: WebuiSettingsService, useValue: {getConnection: () => '/api', getSetting: () => '1000'}},
                {provide: ToasterService, useValue: {}}, {provide: LeftSidebarService, useValue: {}}
            ]
        });
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        document.querySelectorAll('.modal-backdrop').forEach(backdrop => backdrop.remove());
    });

    it('keeps wide relational results inside a bounded, resizable dialog with accessible scrollbars', fakeAsync(() => {
        const fixture = TestBed.createComponent(MappingPreviewDialogComponent);
        const component = fixture.componentInstance;
        const request = new Subject<any>();
        component.open(request);
        fixture.detectChanges();
        flush();
        fixture.detectChanges();
        const root: HTMLElement = fixture.nativeElement;
        const dialog = root.querySelector<HTMLElement>('.mapping-preview-modal > .modal-dialog');
        const initial = dialog.getBoundingClientRect();
        request.next({dataModel: DataModel.RELATIONAL, queryType: QueryType.DQL, currentPage: 1, highestPage: 1,
            header: Array.from({length: 30}, (_, i) => ({name: `column_${i}`, dataType: 'VARCHAR'})),
            data: Array.from({length: 100}, (_, row) => Array.from({length: 30}, (_, column) => `value ${row}/${column}`))});
        fixture.detectChanges();
        flush();
        fixture.detectChanges();
        const bounds = dialog.getBoundingClientRect();
        expect(bounds.width).toBeCloseTo(initial.width, 0);
        expect(bounds.height).toBeCloseTo(initial.height, 0);
        expect(bounds.width).toBeGreaterThan(300);
        expect(bounds.height).toBeGreaterThan(200);
        expect(bounds.left).toBeGreaterThanOrEqual(0);
        expect(bounds.top).toBeGreaterThanOrEqual(0);
        expect(bounds.right).toBeLessThan(window.innerWidth);
        expect(bounds.bottom).toBeLessThan(window.innerHeight);
        expect(getComputedStyle(dialog).resize).toBe('both');
        const body = root.querySelector<HTMLElement>('.mapping-preview-modal .modal-body');
        const footer = root.querySelector<HTMLElement>('.mapping-preview-modal .modal-footer');
        expect(body.scrollWidth).toBeGreaterThan(body.clientWidth);
        expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
        expect(getComputedStyle(root.querySelector('#data-table-wrapper')).overflowX).toBe('visible');
        body.scrollLeft = body.scrollWidth;
        body.scrollTop = 80;
        expect(body.scrollLeft).toBeGreaterThan(0);
        expect(body.scrollTop).toBeGreaterThan(0);
        expect(body.scrollTop).toBeLessThan(body.scrollHeight - body.clientHeight);
        expect(body.getBoundingClientRect().bottom).toBeLessThanOrEqual(footer.getBoundingClientRect().top + 1);
        expect(root.querySelectorAll('#data-table thead th').length).toBe(30);
        const lastColumn = root.querySelector<HTMLElement>('#data-table thead th:last-child');
        expect(lastColumn.getBoundingClientRect().right).toBeLessThanOrEqual(body.getBoundingClientRect().right + 1);

        dialog.style.width = '500px';
        dialog.style.height = '360px';
        expect(dialog.getBoundingClientRect().width).toBeLessThanOrEqual(500);
        expect(dialog.getBoundingClientRect().height).toBeLessThanOrEqual(360);
        component.close();
        fixture.detectChanges();
        flush();
        component.open(new Subject<any>());
        fixture.detectChanges();
        flush();
        fixture.detectChanges();
        expect(dialog.style.width).toBe('');
        expect(dialog.style.height).toBe('');
        expect(dialog.getBoundingClientRect().width).toBeCloseTo(initial.width, 0);
        expect(dialog.getBoundingClientRect().height).toBeCloseTo(initial.height, 0);
        fixture.destroy();
        flush();
    }));

    it('shows relational conversion errors in their cells while retaining successful values', () => {
        const fixture = TestBed.createComponent(MappingPreviewDialogComponent);
        const request = new Subject<any>();
        fixture.componentInstance.open(request);
        const message = "Mapping 'Draft', column 'amount': cannot convert invalid to INTEGER";
        request.next({dataModel: DataModel.RELATIONAL, queryType: QueryType.DQL, currentPage: 1, highestPage: 1,
            header: [{name: 'id', dataType: 'INTEGER'}, {name: 'amount', dataType: 'INTEGER'}, {name: 'origin', dataType: 'VARCHAR'}],
            data: [['1', null, 'CRM'], ['2', '42', 'CRM']], cellErrors: {0: {1: message}}});
        fixture.detectChanges();
        fixture.detectChanges();
        const root: HTMLElement = fixture.nativeElement;
        const error = root.querySelector<HTMLDetailsElement>('#data-table tbody details');
        expect(error.querySelector('summary').textContent).toBe('Conversion error');
        expect(error.textContent).toContain(message);
        expect(root.querySelectorAll('#data-table tbody tr').length).toBe(2);
        expect(root.textContent).toContain('42');
        expect(root.textContent).toContain('CRM');
        expect(fixture.componentInstance.error).toBeNull();
        fixture.destroy();
    });

    it('keeps long document results inside the same bounded dialog', fakeAsync(() => {
        const fixture = TestBed.createComponent(MappingPreviewDialogComponent);
        const request = new Subject<any>();
        fixture.componentInstance.open(request);
        request.next({dataModel: DataModel.DOCUMENT, queryType: QueryType.DQL, currentPage: 1, highestPage: 1,
            header: [{name: 'Document', dataType: 'DOCUMENT'}],
            data: Array.from({length: 100}, (_, i) => JSON.stringify({amount: i}))});
        fixture.detectChanges();
        flush();
        fixture.detectChanges();
        const root: HTMLElement = fixture.nativeElement;
        const bounds = root.querySelector('.mapping-preview-modal > .modal-dialog').getBoundingClientRect();
        const body = root.querySelector<HTMLElement>('.mapping-preview-modal .modal-body');
        expect(bounds.left).toBeGreaterThanOrEqual(0);
        expect(bounds.right).toBeLessThan(window.innerWidth);
        expect(bounds.top).toBeGreaterThanOrEqual(0);
        expect(bounds.bottom).toBeLessThan(window.innerHeight);
        expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
        fixture.destroy();
        flush();
    }));

    it('preserves query connections for ordinary data viewers outside the constructor injection context', fakeAsync(() => {
        const socket = spyOn(window, 'WebSocket').and.returnValue({readyState: 0, close: () => {}, send: () => {}} as any);
        const fixture = TestBed.createComponent(MappingPreviewDialogComponent);
        fixture.componentInstance.config.staticResult = false;
        const request = new Subject<any>();
        fixture.componentInstance.open(request);
        request.next({dataModel: DataModel.RELATIONAL, queryType: QueryType.DQL, currentPage: 1, highestPage: 1, header: [], data: []});
        fixture.detectChanges();
        fixture.detectChanges();
        expect(socket).toHaveBeenCalledTimes(1);
        fixture.destroy();
        flush();
        discardPeriodicTasks();
    }));

    for (const dataModel of [DataModel.RELATIONAL, DataModel.DOCUMENT]) {
        it(`renders the existing ${dataModel} viewer without a query connection or edit controls`, () => {
            const socket = spyOn(window, 'WebSocket');
            const fixture = TestBed.createComponent(MappingPreviewDialogComponent);
            const request = new Subject<any>();
            fixture.componentInstance.open(request);
            request.next({dataModel, queryType: QueryType.DQL, currentPage: 1, highestPage: 1,
                header: [{name: dataModel === DataModel.DOCUMENT ? 'Document' : 'amount', dataType: dataModel === DataModel.DOCUMENT ? 'DOCUMENT' : 'INTEGER'}],
                data: dataModel === DataModel.DOCUMENT ? ['{"amount":42}'] : [['42']]});
            fixture.detectChanges();
            fixture.detectChanges();
            expect(fixture.nativeElement.querySelector(dataModel === DataModel.DOCUMENT ? 'app-data-card' : 'app-data-table')).toBeTruthy();
            expect(fixture.nativeElement.textContent).toContain('42');
            expect(fixture.nativeElement.querySelector('#insertRow, .toggle-insert, .table-filter, #editColSave')).toBeNull();
            expect(socket).not.toHaveBeenCalled();
            fixture.destroy();
        });
    }
});
