using Api.SeedWork;
using Api.SeedWork.Extensions;
using Application.Persons.Commands;
using Application.Persons.Queries;
using Application.RetailerListings;
using Application.SeedWork.Models;
using Application.SeedWork.Security;
using MediatR;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

namespace Api.Endpoints;

public class Persons : EndpointGroupBase
{
    public override void Map(WebApplication app)
    {
        var group = app
            .MapGroupCustom(customGroupName: "persons")
            .RequireAuthorization(AuthorizationPolicies.Administrator);
        var dashboardGroup = app
            .MapGroupCustom(customGroupName: "dashboard")
            .RequireAuthorization(AuthorizationPolicies.Administrator);

        group.MapPost(string.Empty, CreatePerson);
        group.MapGet("/{personId:guid}", GetPerson);
        group.MapPut("/{personId:guid}", UpdatePerson);
        group.MapDelete("/{personId:guid}", DeletePerson);
        group.MapGet("/{companyPersonId:guid}/retailer-listings", GetCompanyRetailerListings)
            .WithName("GetCompanyRetailerListings")
            .WithSummary("Get retailer listings across all locations for a company Person")
            .Produces<PagedResult<RetailerListingDto>>()
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound);
        dashboardGroup.MapGet("/persons/search", SearchDashboardPersons)
            .WithSummary("Search Persons by name or tax identifier, or find exact EIK matches");
        dashboardGroup.MapGet("/persons/companies/search", SearchCompanyPersons)
            .WithName("SearchCompanyPersons")
            .WithSummary("Search existing company Persons for legal-entity selection");
        dashboardGroup.MapGet("/persons", GetDashboardPersons);
    }

    private static async Task<IResult> CreatePerson(IMediator mediator, CreatePersonCommand command)
    {
        var personId = await mediator.Send(command);
        return TypedResults.Created($"/persons/{personId}", new { id = personId });
    }

    private static async Task<Ok<PersonDetailsDto>> GetPerson(IMediator mediator, Guid personId)
    {
        var person = await mediator.Send(new PersonByIdQuery { PersonId = personId });
        return TypedResults.Ok(person);
    }

    private static async Task<NoContent> UpdatePerson(IMediator mediator, Guid personId, UpdatePersonCommand command)
    {
        command.Id = personId;
        await mediator.Send(command);
        return TypedResults.NoContent();
    }

    private static async Task<NoContent> DeletePerson(IMediator mediator, Guid personId)
    {
        await mediator.Send(new DeletePersonCommand { Id = personId });
        return TypedResults.NoContent();
    }

    private static async Task<Ok<PagedResult<RetailerListingDto>>> GetCompanyRetailerListings(
        IMediator mediator,
        [AsParameters] CompanyRetailerListingsQuery query,
        CancellationToken cancellationToken) =>
        TypedResults.Ok(await mediator.Send(query, cancellationToken));

    private static async Task<Ok<PagedResult<PersonTableDto>>> GetDashboardPersons(
        IMediator mediator,
        [AsParameters] DashboardPersonsQuery query
    )
    {
        var persons = await mediator.Send(query);
        return TypedResults.Ok(persons);
    }

    private static async Task<Ok<List<PersonLookupDto>>> SearchDashboardPersons(
        IMediator mediator,
        [AsParameters] PersonSearchQuery query,
        CancellationToken cancellationToken
    )
    {
        var persons = await mediator.Send(query, cancellationToken);
        return TypedResults.Ok(persons);
    }

    private static async Task<Ok<List<CompanyPersonLookupDto>>> SearchCompanyPersons(
        IMediator mediator,
        [AsParameters] CompanyPersonSearchQuery query,
        CancellationToken cancellationToken)
    {
        var persons = await mediator.Send(query, cancellationToken);
        return TypedResults.Ok(persons);
    }
}
