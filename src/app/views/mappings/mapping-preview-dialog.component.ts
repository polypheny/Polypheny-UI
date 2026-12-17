import {CommonModule} from '@angular/common';
import {CdkDrag, CdkDragHandle} from '@angular/cdk/drag-drop';
import {Component, ElementRef, OnDestroy, ViewChild} from '@angular/core';
import {AlertModule, ButtonModule, ModalModule, SpinnerModule} from '@coreui/angular';
import {Observable, Subscription} from 'rxjs';
import {ComponentsModule} from '../../components/components.module';
import {EntityConfig} from '../../components/data-view/data-table/entity-config';
import {Result} from '../../components/data-view/models/result-set.model';
import {MappingService} from '../../services/mapping.service';
import {MappingError} from './mapping.model';

@Component({
    selector: 'app-mapping-preview-dialog',
    standalone: true,
    imports: [CommonModule, CdkDrag, CdkDragHandle, AlertModule, ButtonModule, ModalModule, SpinnerModule, ComponentsModule],
    styleUrls: ['./mapping-preview-dialog.component.scss'],
    template: `
        <c-modal #previewModal class="mapping-preview-modal" [scrollable]="true" [visible]="visible" (visibleChange)="!$event && close()"
                 aria-labelledby="mapping-preview-title">
            <c-modal-header cdkDrag cdkDragHandle cdkDragRootElement=".modal-dialog" cdkDragBoundary=".mapping-preview-modal">
                <h4 cModalTitle id="mapping-preview-title">Mapping preview</h4>
            </c-modal-header>
            <c-modal-body>
                <div *ngIf="loading" role="status"><c-spinner size="sm"></c-spinner> Loading preview…</div>
                <c-alert *ngIf="error" color="danger" role="alert">
                    {{ error.message }}
                    <ul *ngIf="fieldErrors.length"><li *ngFor="let field of fieldErrors">{{ field }}</li></ul>
                </c-alert>
                <ng-container *ngIf="result && !loading">
                    <p *ngIf="!result.data?.length" role="status">The mapping produced no results for this sample.</p>
                    <app-data-view [result]="result" [config]="config"></app-data-view>
                </ng-container>
            </c-modal-body>
            <c-modal-footer><button cButton color="light" type="button" (click)="close()">Close</button></c-modal-footer>
        </c-modal>
    `
})
export class MappingPreviewDialogComponent implements OnDestroy {
    @ViewChild('previewModal', {read: ElementRef, static: true}) private modal: ElementRef<HTMLElement>;
    @ViewChild(CdkDrag, {static: true}) private drag: CdkDrag;
    visible = false;
    loading = false;
    result: Result<any, any>;
    error: MappingError;
    readonly config: EntityConfig = {
        create: false, update: false, delete: false, sort: false, search: false, exploring: false, hideCreateView: true, staticResult: true
    };
    private request: Subscription;

    get fieldErrors(): string[] {
        return Object.entries(this.error?.fieldErrors ?? {}).map(([field, message]) => `${field}: ${message}`);
    }

    open(request: Observable<Result<any, any>>) {
        this.request?.unsubscribe();
        this.drag?.reset();
        const dialog = this.modal?.nativeElement.querySelector<HTMLElement>('.modal-dialog');
        dialog?.style.removeProperty('width');
        dialog?.style.removeProperty('height');
        this.result = null;
        this.error = null;
        this.loading = true;
        this.visible = true;
        this.request = request.subscribe({
            next: result => {
                this.result = result;
                this.loading = false;
            },
            error: error => {
                this.error = MappingService.error(error);
                this.loading = false;
            }
        });
    }

    close() {
        this.request?.unsubscribe();
        this.visible = false;
        this.loading = false;
        this.result = null;
        this.error = null;
    }

    ngOnDestroy() {
        this.close();
    }
}
