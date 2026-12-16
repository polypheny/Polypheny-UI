import {CommonModule} from '@angular/common';
import {Component, EventEmitter, inject, Input, OnChanges, OnDestroy, Output, SimpleChanges} from '@angular/core';
import {FormControl, ReactiveFormsModule, Validators} from '@angular/forms';
import {ButtonModule, FormModule, SpinnerModule} from '@coreui/angular';
import {Subscription} from 'rxjs';
import {TooltipModule} from 'ngx-bootstrap/tooltip';
import {DocumentSchema, DocumentSchemaSource, MappingError} from './mapping.model';
import {DocumentRulesEditor} from './document-mapping-rules';
import {MappingService} from '../../services/mapping.service';
import {DocumentSourcePathComponent} from './document-source-path.component';

@Component({
    selector: 'app-document-mapping-rules',
    standalone: true,
    imports: [CommonModule, ReactiveFormsModule, ButtonModule, FormModule, SpinnerModule, DocumentSourcePathComponent, TooltipModule],
    templateUrl: './document-mapping-rules.component.html',
    styleUrls: ['./document-mapping-rules.component.scss']
})
export class DocumentMappingRulesComponent implements OnChanges, OnDestroy {
    @Input() editor: DocumentRulesEditor;
    @Input() disabled = false;
    @Input() serverError: MappingError;
    @Input() source: DocumentSchemaSource;
    @Output() rulesChange = new EventEmitter<void>();
    private subscription: Subscription;
    private discoveryRequest: Subscription;
    private sourceIdentity: string;
    private readonly mappings = inject(MappingService);
    readonly sampleSize = new FormControl(10, {nonNullable: true, validators: [Validators.min(1), Validators.max(1000),
        control => Number.isInteger(control.value) ? null : {integer: true}]});
    schema: DocumentSchema;
    discovering = false;
    discoveryError: string;

    ngOnChanges(changes: SimpleChanges) {
        if (changes.editor) {
            this.subscription?.unsubscribe();
            this.subscription = this.editor.form.valueChanges.subscribe(() => this.rulesChange.emit());
        }
        const identity = this.source && JSON.stringify('mappingId' in this.source
            ? [this.source.adapterId, this.source.mappingId]
            : [this.source.adapterId, this.source.sourceEntityId, this.source.sourceAllocationId]);
        if (identity !== this.sourceIdentity) {
            this.sourceIdentity = identity;
            this.discoveryRequest?.unsubscribe();
            this.discovering = false;
            this.schema = null;
            this.discoveryError = null;
        }
    }

    get canDiscover(): boolean {
        return !!this.source && !this.disabled && !this.discovering && this.sampleSize.valid;
    }

    tooltipError(index: number, field: string): string | null {
        const row = this.editor.fields.at(index);
        if (field === 'targetPath' && this.editor.targetPathOptional(row.controls.type.value)) {
            return this.editor.visibleError(index, field, this.serverError);
        }
        const value = row.get(field)?.value;
        if ((['sourcePath', 'targetPath', 'value', 'defaultValue'].includes(field) && !value?.trim())
            || (['targetType', 'valueType', 'defaultType'].includes(field) && !value)) {
            return null;
        }
        return this.editor.visibleError(index, field, this.serverError);
    }

    discover() {
        if (!this.canDiscover) {
            return;
        }
        this.discovering = true;
        this.discoveryError = null;
        this.discoveryRequest = this.mappings.discoverDocumentSchema(this.source, this.sampleSize.value).subscribe({
            next: schema => {
                this.schema = schema;
                this.discovering = false;
            },
            error: error => {
                this.discoveryError = MappingService.error(error).message;
                this.discovering = false;
            }
        });
    }

    ngOnDestroy() {
        this.subscription?.unsubscribe();
        this.discoveryRequest?.unsubscribe();
    }
}
