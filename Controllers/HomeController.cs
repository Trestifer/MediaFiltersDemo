using System.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using MediaFiltersDemo.Models;

namespace MediaFiltersDemo.Controllers;

public class HomeController : Controller
    {
        private readonly IWebHostEnvironment _env;
        public HomeController(IWebHostEnvironment env) => _env = env;

        public IActionResult Index()
        {
            return View();
        }

        [HttpGet]
        public IActionResult GetFilters()
        {
            var basePath = Path.Combine(_env.WebRootPath, "filters");
            if (!Directory.Exists(basePath)) return Json(new object[0]);

            var dirs = Directory.GetDirectories(basePath)
                .Select(d => Path.GetFileName(d))
                .Where(n => !string.IsNullOrWhiteSpace(n))
                .OrderBy(n => n)
                .Select(name => new
                {
                    id = name,
                    manifestUrl = $"/filters/{name}/manifest.json",
                    previewUrl = System.IO.File.Exists(Path.Combine(basePath, name, "preview.jpg"))
                                ? $"/filters/{name}/preview.jpg" : null
                })
                .ToList();

            return Json(dirs);
        }
    }
