import React from 'react';
import {
  Box,
  Typography,
  Card,
  CardContent,
  Button,
  List,
  ListItem,
  ListItemIcon,
  ListItemText
} from '@mui/material';
import { styled } from '@mui/material/styles';
import Check from '@mui/icons-material/Check';

const PricingCards = () => {

  const plans = [
    {
      id: 1,
      title: 'Free',
      price: '$0',
      features: [
        'Unlimited notes',
        'Unlimited revision',
        'Spaced repetition',
        'Browser extension',
        'iOS & Android apps (coming soon)'
      ],
      buttonText: 'Get Started Free',
      isPopular: false
    },
    {
      id: 2,
      title: 'Pro',
      price: '$5',
      priceSubtext: 'monthly',
      features: [
        'Everything in Free, plus',
        'Advanced note taking',
        'Advanced revision',
        'Advanced spaced repetition',
        'AI assisted encoding',
        'Unlimited quiz',
        'Organize notes into topics',
        'Collaborate, publish and share your topics and notes'
      ],
      buttonText: 'Coming Soon',
      isPopular: false,
      disabled: true
    }
  ];

  // Styled components
  const CardsContainer = styled(Box)({
    display: 'flex',
    gap: '32px',
    justifyContent: 'center',
    alignItems: 'stretch',
    marginTop: '40px',
    flexWrap: 'wrap',
    paddingTop: '20px'
  });

  const PricingCard = styled(Card)({
    minWidth: '360px',
    maxWidth: '380px',
    borderRadius: '16px',
    position: 'relative',
    transition: 'transform 0.2s ease-in-out, box-shadow 0.2s ease-in-out',
    '&:hover': {
      transform: 'translateY(-4px)',
    }
  });

  const PopularPricingCard = styled(PricingCard)(({ theme }) => ({
    boxShadow: `0 8px 32px ${theme.palette.primary.main}4D`, // 0.3 opacity
    border: `2px solid ${theme.palette.primary.main}`,
    '&:hover': {
      transform: 'translateY(-4px)',
      boxShadow: `0 12px 40px ${theme.palette.primary.main}66` // 0.4 opacity
    }
  }));

  const RegularPricingCard = styled(PricingCard)({
    boxShadow: '0 4px 16px rgba(0, 0, 0, 0.1)',
    border: '1px solid #e0e0e0',
    '&:hover': {
      transform: 'translateY(-4px)',
      boxShadow: '0 8px 24px rgba(0, 0, 0, 0.15)'
    }
  });

  const PopularBadge = styled(Box)(({ theme }) => ({
    position: 'absolute',
    top: 0,
    right: 0,
    backgroundColor: theme.palette.primary.main,
    color: '#fff',
    fontSize: '0.75rem',
    fontWeight: 600,
    fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
    padding: '6px 12px',
    borderTopRightRadius: '8px',
    borderBottomLeftRadius: '8px',
    textTransform: 'uppercase',
    letterSpacing: '0.5px',
    boxShadow: '0 2px 4px rgba(0, 0, 0, 0.1)',
    zIndex: 1
  }));

  const PricingCardContent = styled(CardContent)({
    padding: '32px 24px',
    textAlign: 'center',
    height: '100%',
    display: 'flex',
    flexDirection: 'column'
  });

  const PlanTitle = styled(Typography)({
    fontSize: '1.75rem',
    fontWeight: 700,
    color: '#333',
    marginBottom: '8px',
    fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
    textTransform: 'capitalize'
  });

  const PlanPrice = styled(Typography)({
    fontSize: '3rem',
    fontWeight: 800,
    color: '#333',
    marginBottom: '4px',
    fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif'
  });

  const PlanSubtext = styled(Typography)({
    fontSize: '1rem',
    color: '#666',
    fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif'
  });

  const PriceSection = styled(Box)({
    minHeight: '120px', // Fixed height to ensure alignment
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'flex-start',
    marginBottom: '32px'
  });

  const FeaturesList = styled(List)({
    padding: 0,
    marginBottom: '32px',
    flex: 1
  });

  const FeatureItem = styled(ListItem)({
    padding: '8px 0',
    alignItems: 'flex-start'
  });

  const FeatureIcon = styled(ListItemIcon)(({ theme }) => ({
    minWidth: '32px',
    marginTop: '2px',
    color: theme.palette.primary.main
  }));

  const FeatureText = styled(ListItemText)({
    margin: 0,
    '& .MuiListItemText-primary': {
      fontSize: '1rem',
      color: '#555',
      fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
      lineHeight: 1.5
    }
  });

  const PlanButton = styled(Button)({
    borderRadius: '12px',
    padding: '14px 28px',
    fontSize: '1rem',
    fontWeight: 600,
    textTransform: 'none',
    fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
    boxShadow: 'none',
    transition: 'all 0.2s ease-in-out',
    '&:hover': {
      transform: 'translateY(-1px)',
    }
  });

  const PopularButton = styled(PlanButton)(({ theme }) => ({
    backgroundColor: theme.palette.primary.main,
    color: '#fff',
    border: 'none',
    '&:hover': {
      backgroundColor: theme.palette.primary.dark,
      transform: 'translateY(-1px)',
      boxShadow: `0 4px 12px ${theme.palette.primary.main}4D` // 0.3 opacity
    }
  }));

  const RegularButton = styled(PlanButton)({
    backgroundColor: '#fff',
    color: '#333',
    border: '2px solid #e0e0e0',
    '&:hover': {
      backgroundColor: '#f5f5f5',
      transform: 'translateY(-1px)',
      boxShadow: '0 4px 12px rgba(0, 0, 0, 0.1)'
    }
  });

  const DisabledButton = styled(PlanButton)({
    backgroundColor: '#f0f0f0',
    color: '#999',
    border: '2px solid #e0e0e0',
    cursor: 'not-allowed',
    '&:hover': {
      backgroundColor: '#f0f0f0',
      transform: 'none',
      boxShadow: 'none'
    }
  });

  const handleButtonClick = (plan) => {
    if (plan.disabled) return;

    if (plan.id === 1) { // Free plan
      navigate('/login');
    }
  };

  return (
    <CardsContainer>
      {plans.map((plan) => {
        const CardComponent = plan.isPopular ? PopularPricingCard : RegularPricingCard;
        let ButtonComponent;

        if (plan.disabled) {
          ButtonComponent = DisabledButton;
        } else if (plan.isPopular) {
          ButtonComponent = PopularButton;
        } else {
          ButtonComponent = RegularButton;
        }

        return (
          <CardComponent key={plan.id}>
            {plan.isPopular && (
              <PopularBadge>Most Popular</PopularBadge>
            )}

            <PricingCardContent>
              <PlanTitle>{plan.title}</PlanTitle>

              <PriceSection>
                <PlanPrice>{plan.price}</PlanPrice>
                {plan.priceSubtext && (
                  <PlanSubtext>per {plan.priceSubtext}</PlanSubtext>
                )}
              </PriceSection>

              <FeaturesList>
                {plan.features.map((feature, index) => (
                  <FeatureItem key={index}>
                    <FeatureIcon>
                      <Check sx={{ fontSize: '20px' }} />
                    </FeatureIcon>
                    <FeatureText primary={feature} />
                  </FeatureItem>
                ))}
              </FeaturesList>

              <ButtonComponent
                variant="contained"
                fullWidth
                disabled={plan.disabled}
                onClick={() => handleButtonClick(plan)}
              >
                {plan.buttonText}
              </ButtonComponent>
            </PricingCardContent>
          </CardComponent>
        );
      })}
    </CardsContainer>
  );
};

export default PricingCards;