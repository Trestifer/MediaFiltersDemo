using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc;
using System.IO;
using System.Linq;

[ApiController]
[Route("api/[controller]")]
public class FiltersController : ControllerBase
{
    private readonly IWebHostEnvironment _env;
    public FiltersController(IWebHostEnvironment env) => _env = env;

    [HttpGet]
    public IActionResult GetAll()
    {
        var basePath = Path.Combine(_env.WebRootPath, "filters");
        if (!Directory.Exists(basePath))
            return Ok(new object[0]);

        var dirs = Directory.GetDirectories(basePath)
            .Select(d => Path.GetFileName(d))
            .Where(n => !string.IsNullOrWhiteSpace(n))
            .OrderBy(n => n)
            .Select(name => new {
                id = name,
                manifestUrl = $"/filters/{name}/manifest.json",
                previewUrl = System.IO.File.Exists(Path.Combine(basePath, name, "preview.jpg"))
                             ? $"/filters/{name}/preview.jpg" : null
            })
            .ToList();

        return Ok(dirs);
    }

    // Optional: return manifest server-side (sanitizes path)
    [HttpGet("{name}/manifest")]
    public IActionResult GetManifest(string name)
    {
        var safe = Path.GetFileName(name);
        var manifestPath = Path.Combine(_env.WebRootPath, "filters", safe, "manifest.json");
        if (!System.IO.File.Exists(manifestPath)) return NotFound();
        var content = System.IO.File.ReadAllText(manifestPath);
        return Content(content, "application/json");
    }
}
