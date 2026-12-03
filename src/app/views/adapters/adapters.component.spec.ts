import {CommonModule} from '@angular/common';
import {NO_ERRORS_SCHEMA} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {ReactiveFormsModule} from '@angular/forms';
import {ActivatedRoute, convertToParamMap, Router} from '@angular/router';
import {NEVER, of, Subject} from 'rxjs';
import {LeftSidebarService} from '../../components/left-sidebar/left-sidebar.service';
import {ToasterService} from '../../components/toast-exposer/toaster.service';
import {AdapterTemplateModel, DeployMode} from '../../models/catalog.model';
import {CatalogService} from '../../services/catalog.service';
import {CrudService} from '../../services/crud.service';
import {AdapterType} from './adapter.model';
import {AdaptersComponent} from './adapters.component';

describe('AdaptersComponent deployment dialog', () => {
    let fixture: ComponentFixture<AdaptersComponent>;
    let component: AdaptersComponent;
    let createAdapter: jasmine.Spy;
    const adapter: AdapterTemplateModel = {
        adapterName: 'Example', adapterType: AdapterType.STORE, persistent: true,
        description: '', modes: [DeployMode.DOCKER],
        settings: [{
            name: 'imageVariant', type: 'LIST', defaultValue: 'Full', options: ['Minimal', 'Full'],
            appliesTo: [DeployMode.DOCKER], required: true, modifiable: false, canBeNull: false,
            nameAlias: null, alias: null, description: '', subOf: null, fileNames: [], dynamic: false, position: 0
        }],
        presets: [{name: 'Minimal', description: '', mode: DeployMode.DOCKER, settings: {imageVariant: 'Minimal'}}]
    };

    beforeEach(async () => {
        const params = {action: 'addStore'};
        createAdapter = jasmine.createSpy('createAdapter').and.returnValue(NEVER);
        await TestBed.configureTestingModule({
            declarations: [AdaptersComponent],
            imports: [CommonModule, ReactiveFormsModule],
            providers: [
                {provide: ActivatedRoute, useValue: {snapshot: {paramMap: convertToParamMap(params)}, params: of(params)}},
                {provide: Router, useValue: {navigate: () => Promise.resolve(true)}},
                {provide: LeftSidebarService, useValue: {close: () => {}}},
                {provide: CatalogService, useValue: {listener: () => {}, getAdapterTemplates: () => [], getStores: () => [], getSources: () => []}},
                {provide: CrudService, useValue: {createAdapter, getAdapterNameValidationRegex: () => /^[a-z][a-z0-9]*$/}},
                {provide: ToasterService, useValue: jasmine.createSpyObj('ToasterService', ['success', 'error'])}
            ],
            schemas: [NO_ERRORS_SCHEMA]
        }).compileComponents();
        fixture = TestBed.createComponent(AdaptersComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    function dialogButton(label: string): HTMLButtonElement | undefined {
        const buttons = fixture.nativeElement.querySelectorAll('c-modal button') as NodeListOf<HTMLButtonElement>;
        return Array.from(buttons).find(button => button.textContent.trim() === label);
    }

    function renderDialog(): void {
        TestBed.flushEffects();
        fixture.detectChanges();
    }

    it('offers the preset before deploying a single-mode adapter', () => {
        component.initDeployModal(adapter);
        renderDialog();
        expect(createAdapter).not.toHaveBeenCalled();
        dialogButton('Minimal').click();
        renderDialog();
        expect(component.activeMode()).toBe(DeployMode.DOCKER);
        expect(component.editingAvailableAdapterForm.value.imageVariant).toBe('Minimal');
        expect(createAdapter).toHaveBeenCalledTimes(1);
    });

    it('opens the settings directly for a single mode without presets', () => {
        component.initDeployModal({...adapter, presets: []});
        renderDialog();
        expect(component.activeMode()).toBe(DeployMode.DOCKER);
        expect(component.editingAvailableAdapterForm.value.imageVariant).toBe('Full');
        expect(dialogButton('Deploy')).toBeDefined();
        expect(dialogButton('Manual Setup')).toBeUndefined();
        expect(createAdapter).not.toHaveBeenCalled();
    });

    it('opens settings without deploying when the user selects the mode manually', () => {
        component.initDeployModal(adapter);
        renderDialog();
        expect(dialogButton('Docker')).toBeUndefined();
        dialogButton('Manual Setup').click();
        renderDialog();
        dialogButton('Docker').click();
        renderDialog();
        expect(component.activeMode()).toBe(DeployMode.DOCKER);
        expect(component.editingAvailableAdapterForm.value.imageVariant).toBe('Full');
        expect(dialogButton('Deploy')).toBeDefined();
        expect(createAdapter).not.toHaveBeenCalled();
    });

    for (const outcome of ['success', 'error']) {
        it(`blocks another request when the dialog reopens and allows a new deployment after ${outcome}`, () => {
            const response = new Subject<object>();
            createAdapter.and.returnValues(response, NEVER);
            component.initDeployModal(adapter);
            renderDialog();
            dialogButton('Minimal').click();
            renderDialog();
            component.deploy();
            expect(createAdapter).toHaveBeenCalledTimes(1);

            dialogButton('Close').click();
            renderDialog();
            component.initDeployModal(adapter);
            renderDialog();
            expect(dialogButton('Minimal').disabled).toBeTrue();
            dialogButton('Minimal').click();
            renderDialog();
            expect(createAdapter).toHaveBeenCalledTimes(1);

            if (outcome === 'success') {
                response.next({});
                response.complete();
                component.initDeployModal(adapter);
            } else {
                response.error(new Error('Deployment failed'));
            }
            renderDialog();
            expect(dialogButton('Minimal').disabled).toBeFalse();
            dialogButton('Minimal').click();
            renderDialog();
            expect(createAdapter).toHaveBeenCalledTimes(2);
        });
    }
});
