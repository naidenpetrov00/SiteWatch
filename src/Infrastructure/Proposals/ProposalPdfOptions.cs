namespace Infrastructure.Proposals;

internal sealed class ProposalPdfOptions
{
    public const string SectionName = "ProposalPdf";

    public ProposalPdfCompanyOptions Company { get; set; } = new();
}

internal sealed class ProposalPdfCompanyOptions
{
    public string Name { get; set; } = string.Empty;
    public string RegistrationNumber { get; set; } = string.Empty;
    public string Address { get; set; } = string.Empty;
    public string Representative { get; set; } = string.Empty;

    public bool IsComplete() =>
        !string.IsNullOrWhiteSpace(Name)
        && !string.IsNullOrWhiteSpace(RegistrationNumber)
        && !string.IsNullOrWhiteSpace(Address)
        && !string.IsNullOrWhiteSpace(Representative);
}
