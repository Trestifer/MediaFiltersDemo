namespace MediaFiltersDemo.Models
{
    public class MediaResultViewModel
    {
        public string? OriginalImagePath { get; set; }
        public string? FilteredImagePath { get; set; }

        public string? OriginalVideoPath { get; set; }
        public string? FilteredVideoPath { get; set; }

        public string? SelectedFilter { get; set; }
        public string? Message { get; set; }
    }
}
