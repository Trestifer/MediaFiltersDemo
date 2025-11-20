var builder = WebApplication.CreateBuilder(args);

// register MVC controllers + views (or at least controllers)
builder.Services.AddControllersWithViews();
// OR: builder.Services.AddControllers();

var app = builder.Build();

if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/Home/Error");
}

// serve wwwroot static files
app.UseStaticFiles();

app.UseRouting();

// add this to ensure attribute/API controllers are mapped
app.MapControllers();

// your existing conventional MVC route (optional if you use MapControllers)
app.MapControllerRoute(
    name: "default",
    pattern: "{controller=Home}/{action=Index}/{id?}");

app.Run();
