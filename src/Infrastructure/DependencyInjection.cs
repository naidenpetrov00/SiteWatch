using System.Reflection;
using Application.Insurance;
using Application.Invoices.Commands;
using Application.WorkPlans;
using Application.SeedWork.Interfaces;
using Application.SeedWork.Security;
using Ardalis.GuardClauses;
using Azure.Storage.Blobs;
using Domain.Entities;
using Infrastructure.Cameras.Services;
using Infrastructure.ActivityCatalog;
using Infrastructure.Data;
using Infrastructure.Data.SeedData;
using Infrastructure.Email;
using Infrastructure.Invoices.Extraction;
using Infrastructure.Invoices.Services;
using Infrastructure.Issues.Services;
using Infrastructure.Issues.Storage;
using Infrastructure.Identity.Services;
using Infrastructure.Insurance;
using Infrastructure.Persons.Services;
using Infrastructure.Products.Services;
using Infrastructure.Retailers.Services;
using Infrastructure.RetailerListings.Services;
using Infrastructure.RetailerExtractionProfiles.Services;
using Infrastructure.RetailerPriceCollections;
using Infrastructure.Offers.Services;
using Infrastructure.Proposals;
using Infrastructure.WorkPlans;
using Infrastructure.SeedWork.Options;
using Infrastructure.Sites.Services;
using Infrastructure.Storage;
using Infrastructure.TerritorialStructure;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using QuestPDF.Infrastructure;

namespace Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddInfrastructureServices(
        this IServiceCollection services,
        IConfiguration configuration
    )
    {
        QuestPDF.Settings.License = LicenseType.Community;

        services.AddMediatR(cfg =>
            cfg.RegisterServicesFromAssembly(Assembly.GetExecutingAssembly())
        );
        var mssqlConnectionString = Guard.Against.NullOrEmpty(
            configuration.GetOptions<MssqlOptions>().ConnectionStringDockerDb,
            "Connection String for docker composed not found!"
        );
        services.AddDbContext<ApplicationDbContext>(options =>
            options.UseSqlServer(mssqlConnectionString)
        );

        services.AddScoped<IJwtTokenService, JwtTokenService>();
        services.AddScoped<IIdentityAuthenticationService, IdentityAuthenticationService>();
        services.AddScoped<IIdentityVerificationService, IdentityVerificationService>();
        services.AddScoped<IIdentityUserService, IdentityUserService>();
        services.AddScoped<AdministratorCreator>();
        var blobStorageOptions = configuration.GetOptions<BlobStorageOptions>();
        var blobStorageConnectionString = Guard.Against.NullOrEmpty(blobStorageOptions.ConnectionString);
        services.AddSingleton<BlobServiceClient>(_ =>
            new BlobServiceClient(
                blobStorageConnectionString,
                CreateBlobClientOptions(blobStorageOptions.ServiceVersion)));

        services.AddScoped<IApplicationDbContext>(provider =>
            provider.GetRequiredService<ApplicationDbContext>()
        );
        services.AddScoped<IImagesService, ImagesService>();
        services.AddScoped<IFilesService, FilesService>();
        services.AddScoped<IVideosService, VideosService>();
        services.AddScoped<ApplicationDbContextInitialiser>();
        services.AddScoped<ApplicationUserSeedData>();
        services.AddScoped<Atelier48VSiteSeedData>();
        services.AddScoped<Atelier48VMediaSeedData>();
        services.AddScoped<PersonSeedData>();
        services.AddScoped<RetailerSeedData>();
        services.AddScoped<RenovationCatalogSeedData>();
        services.AddScoped<ActivityCatalogSeedData>();
        services.AddScoped<RetailerExtractionProfileSeedData>();
        services.AddScoped<BlobInitializer>();
        services.AddScoped<IBlobService, BlobImagesService>();
        services.AddScoped<IFilesBlobService, BlobFilesService>();
        services.AddSingleton<IVideoFileInspector, FfprobeVideoFileInspector>();
        services.AddScoped<IVideosBlobService, BlobVideosService>();
        services.AddScoped<IInvoiceBlobService, BlobInvoiceService>();
        services.AddScoped<IInvoicePhotoRenderer, InvoicePhotoRenderer>();
        services.AddScoped<IEmailService, EmailService>();
        services.AddScoped<InvoiceService>();
        services.AddScoped<IInvoiceService>(provider => provider.GetRequiredService<InvoiceService>());
        services.AddScoped<IInvoiceDraftApprovalService>(provider => provider.GetRequiredService<InvoiceService>());
        services.AddScoped<InvoiceExtractionStore>();
        services.AddScoped<IInvoiceDraftExtractionRetry>(provider =>
            provider.GetRequiredService<InvoiceExtractionStore>());
        services.AddScoped<IIssueService, IssueService>();
        services.AddScoped<IssueAttachmentBlobStorage>();
        services.AddScoped<IIssueAttachmentService, IssueAttachmentService>();
        services.AddScoped<IInsuranceStore, InsuranceStore>();
        services.AddScoped<IInsuranceDocumentStorage, InsuranceDocumentStorage>();
        services.AddScoped<IIdentityService, IdentityService>();
        services.AddScoped<ISiteService, SiteService>();
        services.AddScoped<ICameraService, CameraService>();
        services.AddScoped<IPersonService, PersonService>();
        services.AddScoped<IProductService, ProductService>();
        services.AddScoped<IProductCatalogService, ProductCatalogService>();
        services.AddScoped<ITerritorialStructureService, TerritorialStructureService>();
        services.AddScoped<IRetailerService, RetailerService>();
        services.AddScoped<RetailerListingWriter>();
        services.AddScoped<IRetailerListingService, RetailerListingService>();
        services.AddScoped<IRetailerExtractionProfileService, RetailerExtractionProfileService>();
        services.AddSingleton<RetailerExtractionHostGate>();
        services.AddScoped<IRetailerExtractionEngine, RetailerExtractionEngine>();
        services.AddScoped<IRetailerPriceCollectionService, RetailerPriceCollectionService>();
        services.AddScoped<IOfferOnlinePriceCollectionService, OfferOnlinePriceCollectionService>();
        services.AddScoped<IRetailerPriceCollectionProcessor, RetailerPriceCollectionProcessor>();
        services.AddScoped<IActivityCatalogService, ActivityCatalogService>();
        services.AddScoped<IActivityRequirementService, ActivityRequirementService>();
        services.AddScoped<OfferService>();
        services.AddScoped<IOfferService>(provider => provider.GetRequiredService<OfferService>());
        services.AddScoped<IOfferPricingService, OfferPricingService>();
        services.AddOptions<ProposalPdfOptions>()
            .Bind(configuration.GetSection(ProposalPdfOptions.SectionName))
            .Validate(options => options.Company.IsComplete(),
                "ProposalPdf:Company requires a name, registration number, address, and representative.")
            .ValidateOnStart();
        services.AddScoped<ProposalPdfRenderer>();
        services.AddScoped<ProposalDocumentBlobStorage>();
        services.AddScoped<IProposalService, ProposalService>();
        services.AddScoped<WorkPlanService>();
        services.AddScoped<IWorkPlanService>(provider => provider.GetRequiredService<WorkPlanService>());
        services.AddScoped<ISupplementService>(provider => provider.GetRequiredService<WorkPlanService>());

        services
            .AddIdentity<ApplicationUser, IdentityRole>(options =>
            {
                options.User.RequireUniqueEmail = true;
                options.ClaimsIdentity.RoleClaimType = UserClaimTypes.UserType;
            })
            .AddEntityFrameworkStores<ApplicationDbContext>()
            .AddDefaultTokenProviders()
            .AddSignInManager();

        return services;
    }

    private static BlobClientOptions CreateBlobClientOptions(string? configuredServiceVersion)
    {
        if (string.IsNullOrWhiteSpace(configuredServiceVersion))
        {
            return new BlobClientOptions();
        }

        var enumName = $"V{configuredServiceVersion.Replace('-', '_')}";
        if (!Enum.TryParse<BlobClientOptions.ServiceVersion>(enumName, ignoreCase: true, out var serviceVersion))
        {
            throw new InvalidOperationException(
                $"Unsupported BlobStorage service version '{configuredServiceVersion}'.");
        }

        return new BlobClientOptions(serviceVersion);
    }
}
