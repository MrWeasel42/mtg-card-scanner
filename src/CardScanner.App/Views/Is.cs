using System.Globalization;
using Avalonia.Data.Converters;

namespace CardScanner.App.Views;

/// <summary>True when the value is the word given as the parameter (the lit button of the side menu).</summary>
public sealed class Is : IValueConverter
{
    public static readonly Is Same = new();
    public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture) => Equals(value as string, parameter as string);
    public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture) => throw new NotSupportedException();
}
