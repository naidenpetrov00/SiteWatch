using Domain.Entities;
using Domain.SeedWork.Enums;
using FluentValidation;
using FluentValidation.Results;

namespace Application.Insurance;

internal static class InsuranceValidation
{
    public static void ValidatePolicy(InsurancePolicyInput input, string prefix = "")
    {
        RequireText(input.Insurer, SiteInsurancePolicy.MaxInsurerLength, prefix + "insurer");
        RequireText(input.PolicyNumber, SiteInsurancePolicy.MaxPolicyNumberLength, prefix + "policyNumber");
        ValidateCoverage(input.Coverage, prefix + "coverage");
        CheckLength(input.CoverageDescription, SiteInsurancePolicy.MaxCoverageDescriptionLength, prefix + "coverageDescription");
        if (input.EndDate < input.StartDate)
        {
            throw Invalid(prefix + "endDate", "The end date cannot be before the start date.");
        }

        if (!string.IsNullOrWhiteSpace(input.ClaimsPhone))
        {
            ValidatePhone(input.ClaimsPhone, prefix + "claimsPhone");
        }
    }

    public static void ValidateRequest(SubmitInsuranceRequestInput input)
    {
        ValidateCoverage(input.Coverage, "coverage");
        RequireText(input.ContactPhone, SiteInsurancePolicy.MaxPhoneLength, "contactPhone");
        ValidatePhone(input.ContactPhone, "contactPhone");
        CheckLength(input.Note, SiteInsuranceRequest.MaxNoteLength, "note");
        if (input.RenewalOfPolicyId == Guid.Empty)
        {
            throw Invalid("renewalOfPolicyId", "A valid policy ID is required.");
        }
    }

    public static void ValidateTransition(ChangeInsuranceRequestStatusInput input)
    {
        if (!Enum.IsDefined(input.Status))
        {
            throw Invalid("status", "An insurance request status is required.");
        }

        if (input.Status == InsuranceRequestStatus.PolicyIssued)
        {
            if (input.PolicyId.HasValue == (input.Policy is not null) || input.PolicyId == Guid.Empty)
            {
                throw Invalid("policyId", "Supply exactly one existing policy ID or new policy.");
            }

            if (input.Policy is not null)
            {
                ValidatePolicy(input.Policy, "policy.");
            }
        }
        else if (input.PolicyId.HasValue || input.Policy is not null)
        {
            throw Invalid("policyId", "A policy is accepted only with the PolicyIssued status.");
        }
    }

    public static void ValidatePage(int pageIndex, int pageSize)
    {
        if (pageSize is < 1 or > 1000)
        {
            throw Invalid("pageSize", "Page size must be between 1 and 1000.");
        }

        if (pageIndex < 0 || pageIndex > int.MaxValue / pageSize)
        {
            throw Invalid("pageIndex", "The page index is outside the supported range.");
        }
    }

    public static ValidationException Invalid(string field, string message) =>
        new([new ValidationFailure(field, message)]);

    public static string? OptionalText(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static void RequireText(string? value, int maxLength, string field)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            throw Invalid(field, "A value is required.");
        }

        CheckLength(value, maxLength, field);
    }

    private static void CheckLength(string? value, int maxLength, string field)
    {
        if (value?.Trim().Length > maxLength)
        {
            throw Invalid(field, $"The value may contain up to {maxLength} characters.");
        }
    }

    private static void ValidateCoverage(InsuranceCoverage coverage, string field)
    {
        if (!Enum.IsDefined(coverage))
        {
            throw Invalid(field, "Use Building, Contents or Both.");
        }
    }

    private static void ValidatePhone(string value, string field)
    {
        CheckLength(value, SiteInsurancePolicy.MaxPhoneLength, field);
        if (value.Count(char.IsAsciiDigit) < 5
            || value.Any(character => !char.IsAsciiDigit(character) && character is not ('+' or '-' or '(' or ')' or '.' or ' ')))
        {
            throw Invalid(field, "Enter a phone number containing at least five digits.");
        }
    }
}
