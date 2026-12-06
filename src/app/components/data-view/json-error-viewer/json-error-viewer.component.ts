import {CommonModule} from '@angular/common';
import {Component, computed, input} from '@angular/core';
import {NgxJsonViewerModule} from 'ngx-json-viewer';

interface DocumentFieldError {
    path: string[];
    message: string;
}

export function documentFieldErrors(value: unknown, path: string[] = []): DocumentFieldError[] {
    if (value === null || typeof value !== 'object') {
        return [];
    }
    if (!Array.isArray(value) && Object.keys(value).length === 1 && typeof value['$conversionError'] === 'string') {
        return [{path, message: value['$conversionError']}];
    }
    return Object.entries(value).flatMap(([key, child]) => documentFieldErrors(child, [...path, key]));
}

@Component({
    selector: 'app-json-error-viewer',
    standalone: true,
    imports: [CommonModule, NgxJsonViewerModule],
    templateUrl: './json-error-viewer.component.html',
    styleUrls: ['./json-error-viewer.component.scss']
})
export class JsonErrorViewerComponent {
    value = input<unknown>();
    fieldErrors = input<DocumentFieldError[]>([]);
    expanded = input(false);

    readonly fields = computed(() => Object.entries(this.value() ?? {}).map(([name, value]) => {
        const errors = this.fieldErrors().filter(error => error.path[0] === name)
            .map(error => ({...error, path: error.path.slice(1)}));
        return {
            name,
            value,
            json: {[name]: value},
            error: errors.find(error => !error.path.length)?.message,
            errors: errors.filter(error => error.path.length),
            label: Array.isArray(value) ? 'Array[' + value.length + ']' : 'Object'
        };
    }));
}
