using Avalonia.Controls;
using Avalonia.Input;

namespace CardScanner.App.Views;

/// <summary>Sign in, or who is signed in and how the sync is doing. In Settings, and in place of the web pages until then.</summary>
public partial class AccountView : UserControl
{
    public AccountView()
    {
        InitializeComponent();
        PasswordBox.KeyDown += (_, e) =>
        {
            if (e.Key == Key.Enter && DataContext is CloudLink { NotBusy: true } c) c.SignInCommand.Execute(null);
        };
    }
}
