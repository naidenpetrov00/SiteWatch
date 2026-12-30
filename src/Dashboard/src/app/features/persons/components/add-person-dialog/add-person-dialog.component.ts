import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { merge } from 'rxjs';

import { DashboardPersonLookup } from '../../models/dashboard-person-lookup.model';
import { DashboardPersonsService } from '../../services/dashboard-persons.service';
import { DialogActionBarComponent } from '../../../../shared/ui/dialog-action-bar/dialog-action-bar.component';
import { DialogShellComponent } from '../../../../shared/ui/dialog-shell/dialog-shell.component';
import {
  DialogWizardTabsComponent
} from '../../../../shared/ui/dialog-wizard-tabs/dialog-wizard-tabs.component';
import {
  ADD_PERSON_WIZARD_TABS,
  CONTACT_TYPES,
  AddPersonAddressFormGroup,
  AddPersonBankAccountFormGroup,
  AddPersonContactFormGroup,
  AddPersonContactTypeOption,
  AddPersonDialogFormGroup,
  AddPersonLegalFormOption,
  AddPersonSupplierData,
  AddPersonTypeOption,
  LEGAL_FORM_OPTIONS,
  PERSON_TYPES,
  AddPersonVatCountryCodeOption,
  AddPersonWizardTabId
} from './add-person-dialog.types';
import { AddPersonAddressesSectionComponent } from './sections/add-person-addresses-section.component';
import { AddPersonBankAccountsSectionComponent } from './sections/add-person-bank-accounts-section.component';
import { AddPersonContactsSectionComponent } from './sections/add-person-contacts-section.component';
import { AddPersonPrimaryInfoSectionComponent } from './sections/add-person-primary-info-section.component';
import {
  ADD_PERSON_VALIDATION_LIMITS,
  createRepeatableRowValidator,
  createAtMostOnePrimaryValidator,
  companyNameValidator,
  digitsOnlyValidator,
  lettersOnlyValidator,
  websiteValidator
} from './add-person-dialog.validators';
import { toCreateDashboardPersonRequest } from '../../utils/dashboard-person-request.mapper';
import { getPersonError } from '../../utils/person-error';

@Component({
  selector: 'app-add-person-dialog',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    DialogActionBarComponent,
    DialogShellComponent,
    DialogWizardTabsComponent,
    AddPersonPrimaryInfoSectionComponent,
    AddPersonAddressesSectionComponent,
    AddPersonContactsSectionComponent,
    AddPersonBankAccountsSectionComponent
  ],
  templateUrl: './add-person-dialog.component.html',
  styleUrl: './add-person-dialog.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AddPersonDialogComponent implements OnInit {
  private readonly formBuilder = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialogRef = inject<MatDialogRef<AddPersonDialogComponent, true | DashboardPersonLookup>>(MatDialogRef);
  private readonly supplier = inject<AddPersonSupplierData | null>(MAT_DIALOG_DATA, { optional: true });
  private readonly dashboardPersonsService = inject(DashboardPersonsService);

  readonly wizardTabs = ADD_PERSON_WIZARD_TABS;
  readonly dialogEyebrow = 'Administration';
  readonly dialogTitle = 'Add Person';
  readonly dialogSubtitle =
    'Capture the primary identity first, then move through addresses, contacts, and bank accounts.';
  readonly selectedTabId = signal<AddPersonWizardTabId>(this.wizardTabs[0].id);
  readonly saveError = signal<string | null>(null);
  readonly isCreatingPerson = signal(false);
  readonly existingSuppliers = signal<readonly DashboardPersonLookup[]>([]);
  readonly personTypes = PERSON_TYPES;
  readonly validationLimits = ADD_PERSON_VALIDATION_LIMITS;

  readonly personForm = this.createPersonForm();

  ngOnInit(): void {
    if (this.supplier) {
      const { name, eik, address } = this.supplier;
      const trimmedName = name.trim();
      const legalForm = LEGAL_FORM_OPTIONS.find(({ value }) => trimmedName.toUpperCase().endsWith(` ${value}`));
      this.personForm.patchValue({
        type: PERSON_TYPES.company,
        companyName: legalForm ? trimmedName.slice(0, -legalForm.value.length).trimEnd() : trimmedName,
        legalForm: legalForm?.value ?? '',
        eik
      });
      if (address.trim()) {
        this.personForm.controls.addresses.at(0).patchValue({ addressDetails: address.trim(), isPrimary: true });
      }

      const { type, eik: eikControl } = this.personForm.controls;
      merge(type.valueChanges, eikControl.valueChanges).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
        if (this.existingSuppliers().length) this.saveError.set(null);
        this.existingSuppliers.set([]);
      });
    }
    this.configurePrimaryInfoValidators();
  }

  closeDialog(): void {
    if (!this.isCreatingPerson()) this.dialogRef.close();
  }

  chooseExistingSupplier(person: DashboardPersonLookup): void {
    this.dialogRef.close(person);
  }

  async submitPerson(): Promise<void> {
    if (this.isCreatingPerson() || this.existingSuppliers().length) return;
    if (this.personForm.invalid) {
      this.personForm.markAllAsTouched();
      return;
    }

    this.saveError.set(null);
    this.isCreatingPerson.set(true);
    this.dialogRef.disableClose = true;
    const request = toCreateDashboardPersonRequest(this.personForm);

    try {
      const { id } = await this.dashboardPersonsService.createPerson(request);
      const firstName = request.firstName?.trim() || null;
      const middleName = request.middleName?.trim() || null;
      const lastName = request.lastName?.trim() || null;
      const companyName = request.companyName?.trim() || null;
      this.dialogRef.close(this.supplier ? {
        id, firstName, middleName, lastName, companyName,
        displayName: companyName ?? [firstName, middleName, lastName].filter(Boolean).join(' '),
        eik: request.eik ?? null
      } : true);
    } catch (error) {
      this.saveError.set(getPersonError(error, 'The person could not be created. Please try again.'));
      if (this.supplier && request.eik && error instanceof HttpErrorResponse && error.status === 409) {
        try {
          const matches = await this.dashboardPersonsService.findByEik(request.eik);
          const { type, eik } = this.personForm.controls;
          if (!this.destroyRef.destroyed && type.value === PERSON_TYPES.company && eik.value === request.eik) {
            this.existingSuppliers.set(matches);
            if (matches.length) this.saveError.set('A person with this EIK already exists. Select the supplier below.');
          }
        } catch {
          this.saveError.set('The person could not be created and the EIK lookup failed. Try again.');
        }
      }
    } finally {
      this.dialogRef.disableClose = false;
      this.isCreatingPerson.set(false);
    }
  }

  setSelectedTab(tabId: string): void {
    if (!this.wizardTabs.some((tab) => tab.id === tabId)) {
      return;
    }

    this.selectedTabId.set(tabId as AddPersonWizardTabId);
  }

  addAddress(): void {
    this.personForm.controls.addresses.push(this.createAddressGroup());
  }

  removeAddress(index: number): void {
    this.personForm.controls.addresses.removeAt(index);
  }

  addContact(): void {
    this.personForm.controls.contacts.push(this.createContactGroup());
  }

  removeContact(index: number): void {
    this.personForm.controls.contacts.removeAt(index);
  }

  addBankAccount(): void {
    this.personForm.controls.bankAccounts.push(this.createBankAccountGroup());
  }

  removeBankAccount(index: number): void {
    this.personForm.controls.bankAccounts.removeAt(index);
  }

  private configurePrimaryInfoValidators(): void {
    const typeControl = this.personForm.controls.type;

    this.applyPrimaryInfoValidators(typeControl.value);
    typeControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((type) => {
      this.applyPrimaryInfoValidators(type);
    });
  }

  private applyPrimaryInfoValidators(type: AddPersonTypeOption): void {
    const {
      firstName,
      middleName,
      lastName,
      companyName,
      legalForm,
      egn,
      eik,
      vatNumber
    } = this.personForm.controls;

    if (type === this.personTypes.individual) {
      firstName.setValidators([
        Validators.required,
        lettersOnlyValidator(),
        Validators.maxLength(this.validationLimits.firstName)
      ]);
      middleName.setValidators([
        lettersOnlyValidator(),
        Validators.maxLength(this.validationLimits.middleName)
      ]);
      lastName.setValidators([
        Validators.required,
        lettersOnlyValidator(),
        Validators.maxLength(this.validationLimits.lastName)
      ]);
      companyName.clearValidators();
      legalForm.clearValidators();
      egn.setValidators([
        Validators.required,
        digitsOnlyValidator(),
        Validators.minLength(this.validationLimits.egnLength),
        Validators.maxLength(this.validationLimits.egnLength)
      ]);
      eik.clearValidators();
      vatNumber.setValidators([Validators.maxLength(this.validationLimits.vatNumberLength)]);
    } else {
      firstName.clearValidators();
      middleName.clearValidators();
      lastName.clearValidators();
      companyName.setValidators([
        Validators.required,
        companyNameValidator(),
        Validators.maxLength(this.validationLimits.companyName)
      ]);
      legalForm.setValidators([Validators.required]);
      egn.clearValidators();
      eik.setValidators([
        Validators.required,
        digitsOnlyValidator(),
        Validators.minLength(this.validationLimits.eikMinLength),
        Validators.maxLength(this.validationLimits.eikMaxLength)
      ]);
      vatNumber.setValidators([Validators.maxLength(this.validationLimits.vatNumberLength)]);
    }

    for (const control of [firstName, middleName, lastName, companyName, legalForm, egn, eik, vatNumber]) {
      control.updateValueAndValidity({ emitEvent: false });
    }
  }

  private createPersonForm(): AddPersonDialogFormGroup {
    const addresses = this.formBuilder.array([this.createAddressGroup()], {
      validators: [createAtMostOnePrimaryValidator('addressMultiplePrimary')]
    });
    const contacts = this.formBuilder.array([this.createContactGroup()], {
      validators: [createAtMostOnePrimaryValidator('contactMultiplePrimary')]
    });
    const bankAccounts = this.formBuilder.array([this.createBankAccountGroup()], {
      validators: [createAtMostOnePrimaryValidator('bankAccountMultiplePrimary')]
    });

    return this.formBuilder.nonNullable.group({
      type: this.formBuilder.nonNullable.control<AddPersonTypeOption>(this.personTypes.individual),
      firstName: this.formBuilder.nonNullable.control(''),
      middleName: this.formBuilder.nonNullable.control(''),
      lastName: this.formBuilder.nonNullable.control(''),
      companyName: this.formBuilder.nonNullable.control(''),
      legalForm: this.formBuilder.nonNullable.control<AddPersonLegalFormOption | ''>(''),
      egn: this.formBuilder.nonNullable.control(''),
      eik: this.formBuilder.nonNullable.control(''),
      vatCountryCode: this.formBuilder.nonNullable.control<AddPersonVatCountryCodeOption>('BG'),
      vatNumber: this.formBuilder.nonNullable.control(''),
      addresses,
      contacts,
      bankAccounts
    }) as AddPersonDialogFormGroup;
   }

  private createAddressGroup(): AddPersonAddressFormGroup {
    return this.formBuilder.nonNullable.group(
      {
        country: this.formBuilder.nonNullable.control('Bulgaria', {
          validators: [Validators.maxLength(this.validationLimits.country)]
        }),
        municipalityId: this.formBuilder.nonNullable.control(''),
        settlementId: this.formBuilder.nonNullable.control(''),
        districtId: this.formBuilder.nonNullable.control(''),
        quarterId: this.formBuilder.nonNullable.control(''),
        postalCode: this.formBuilder.nonNullable.control('', {
          validators: [Validators.maxLength(this.validationLimits.postalCode)]
        }),
        street: this.formBuilder.nonNullable.control('', {
          validators: [Validators.maxLength(this.validationLimits.street)]
        }),
        number: this.formBuilder.nonNullable.control('', {
          validators: [Validators.maxLength(this.validationLimits.number)]
        }),
        building: this.formBuilder.nonNullable.control('', {
          validators: [Validators.maxLength(this.validationLimits.building)]
        }),
        entrance: this.formBuilder.nonNullable.control('', {
          validators: [Validators.maxLength(this.validationLimits.entrance)]
        }),
        floor: this.formBuilder.nonNullable.control('', {
          validators: [Validators.maxLength(this.validationLimits.floor)]
        }),
        apartment: this.formBuilder.nonNullable.control('', {
          validators: [Validators.maxLength(this.validationLimits.apartment)]
        }),
        addressDetails: this.formBuilder.nonNullable.control('', {
          validators: [Validators.maxLength(this.validationLimits.addressDetails)]
        }),
        isPrimary: this.formBuilder.nonNullable.control(false),
        isActive: this.formBuilder.nonNullable.control(true)
      }
    );
  }

  private createContactGroup(): AddPersonContactFormGroup {
    const contactGroup = this.formBuilder.nonNullable.group(
      {
        contactType: this.formBuilder.nonNullable.control<AddPersonContactTypeOption>(
          CONTACT_TYPES.phone
        ),
        value: this.formBuilder.nonNullable.control(''),
        details: this.formBuilder.nonNullable.control('', {
          validators: [Validators.maxLength(this.validationLimits.contactDetails)]
        }),
        isPrimary: this.formBuilder.nonNullable.control(false),
        isActive: this.formBuilder.nonNullable.control(true)
      },
      {
        validators: [createRepeatableRowValidator({
          errorKey: 'contactRowIncomplete',
          requiredField: 'value',
          presenceDefaults: {
            contactType: CONTACT_TYPES.phone,
            value: '',
            details: '',
            isPrimary: false,
            isActive: true
          }
        })]
      }
    );

    this.configureContactValueValidators(contactGroup);
    return contactGroup;
  }

  private createBankAccountGroup(): AddPersonBankAccountFormGroup {
    return this.formBuilder.nonNullable.group(
      {
        iban: this.formBuilder.nonNullable.control('', {
          validators: [Validators.maxLength(this.validationLimits.iban)]
        }),
        bic: this.formBuilder.nonNullable.control('', {
          validators: [Validators.maxLength(this.validationLimits.bic)]
        }),
        bankName: this.formBuilder.nonNullable.control('', {
          validators: [Validators.maxLength(this.validationLimits.bankName)]
        }),
        details: this.formBuilder.nonNullable.control('', {
          validators: [Validators.maxLength(this.validationLimits.bankDetails)]
        }),
        isPrimary: this.formBuilder.nonNullable.control(false),
        isActive: this.formBuilder.nonNullable.control(true)
      },
      {
        validators: [createRepeatableRowValidator({
          errorKey: 'bankAccountRowIncomplete',
          requiredField: 'iban',
          presenceDefaults: {
            iban: '',
            bic: '',
            bankName: '',
            details: '',
            isPrimary: false,
            isActive: true
          }
        })]
      }
    );
  }

  private configureContactValueValidators(contactGroup: AddPersonContactFormGroup): void {
    const applyValidators = (contactType: AddPersonContactTypeOption): void => {
      const valueControl = contactGroup.controls.value;

      if (contactType === CONTACT_TYPES.phone) {
        valueControl.setValidators([
          digitsOnlyValidator(),
          Validators.minLength(this.validationLimits.phoneValueMinLength),
          Validators.maxLength(this.validationLimits.phoneValueMaxLength)
        ]);
      } else if (contactType === CONTACT_TYPES.email) {
        valueControl.setValidators([
          Validators.email,
          Validators.maxLength(this.validationLimits.contactValue)
        ]);
      } else if (contactType === CONTACT_TYPES.website) {
        valueControl.setValidators([
          websiteValidator(),
          Validators.maxLength(this.validationLimits.contactValue)
        ]);
      } else {
        valueControl.setValidators([Validators.maxLength(this.validationLimits.contactValue)]);
      }

      valueControl.updateValueAndValidity({ emitEvent: false });
    };

    applyValidators(contactGroup.controls.contactType.value);
    contactGroup.controls.contactType.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((contactType) => applyValidators(contactType));
  }
}
